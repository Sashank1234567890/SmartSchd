const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const mongoose = require('mongoose');
const { runEngine, verifyBinaryExists } = require('../services/engineRunner');
const { validatePreflight } = require('../services/preflightValidator');
const { computeSoftMetrics } = require('../services/softMetrics');
const { requireAuth, requireAdmin, getOwnerFilter } = require('../middleware/auth');

const Settings = require('../models/Settings');
const Section  = require('../models/Section');
const Teacher  = require('../models/Teacher');
const Room     = require('../models/Room');
const Subject  = require('../models/Subject');
const AlgorithmRun = require('../models/AlgorithmRun');
const Comparison   = require('../models/Comparison');
const PinnedTimetable = require('../models/PinnedTimetable');

function envelope(success, data = null, error = null) {
  return { success, data, error };
}

async function prepareData(rawIds, ownerId = null) {
  const ownerFilter = getOwnerFilter(ownerId);
  let sectionQuery = { ...ownerFilter };
  if (Array.isArray(rawIds) && rawIds.length > 0) {
    sectionQuery = { ...ownerFilter, _id: { $in: rawIds } };
  }

  const [settings, sections, teachers, rooms, allRawSubjects] = await Promise.all([
    Settings.getSingleton(ownerId),
    Section.find(sectionQuery).lean(),
    Teacher.find(ownerFilter).lean(),
    Room.find(ownerFilter).lean(),
    Subject.find(ownerFilter).lean()
  ]);

  if (sections.length === 0) {
    throw new Error('No sections found to schedule. Please add sections in Data Management first.');
  }

  const sectionIds = sections.map(s => s._id);
  const sectionIdSet = new Set(sectionIds.map(id => id.toString()));
  const rawSubjects = (Array.isArray(rawIds) && rawIds.length > 0)
    ? allRawSubjects.filter(s => s.sectionId && sectionIdSet.has(s.sectionId.toString()))
    : allRawSubjects;

  const subjects = rawSubjects.map(s => ({
    ...s,
    requiredRoomType: s.requiredRoomType || (s.type === 'Theory' ? 'Classroom' : 'Laboratory')
  }));

  const pre = await validatePreflight(sectionIds, ownerId, {
    settings,
    sections,
    teachers,
    rooms,
    allSubjects: allRawSubjects
  });
  if (!pre.isValid) {
    throw new Error(`Preflight validation failed: ${pre.errors.map(e => e.message).join('; ')}`);
  }

  return { settings, sections, teachers, rooms, subjects, sectionIds };
}

const ALGO_TIE_PRIORITY = {
  'graph-coloring': 0,
  combined: 1,
  backtracking: 2,
  greedy: 3
};

function buildEffectiveHyperparams(dbSettings, reqConstraintConfig = {}, reqParams = {}) {
  const effectiveWeights = {
    ...(dbSettings.constraintConfig?.weights || {}),
    ...(reqConstraintConfig?.weights || {}),
    ...(reqParams?.weights || {})
  };
  const effectiveMaxConsec = typeof reqConstraintConfig?.maxConsecutivePeriods === 'number'
    ? reqConstraintConfig.maxConsecutivePeriods
    : (typeof reqParams?.maxConsecutivePeriods === 'number'
      ? reqParams.maxConsecutivePeriods
      : (dbSettings.constraintConfig?.maxConsecutivePeriods || 3));
  const effectiveMaxStudentConsec = typeof reqConstraintConfig?.maxConsecutiveStudentPeriods === 'number'
    ? reqConstraintConfig.maxConsecutiveStudentPeriods
    : (typeof reqParams?.maxConsecutiveStudentPeriods === 'number'
      ? reqParams.maxConsecutiveStudentPeriods
      : (dbSettings.constraintConfig?.maxConsecutiveStudentPeriods || 4));
  const effectivePrefWindow = ['any', 'morning', 'midday', 'afternoon'].includes(reqConstraintConfig?.preferredTimeWindow)
    ? reqConstraintConfig.preferredTimeWindow
    : (['any', 'morning', 'midday', 'afternoon'].includes(reqParams?.preferredTimeWindow)
      ? reqParams.preferredTimeWindow
      : (dbSettings.constraintConfig?.preferredTimeWindow || 'any'));
  const effectivePrefPeriods = Array.isArray(reqConstraintConfig?.preferredPeriodIndices)
    ? reqConstraintConfig.preferredPeriodIndices
    : (Array.isArray(reqParams?.preferredPeriodIndices)
      ? reqParams.preferredPeriodIndices
      : (dbSettings.constraintConfig?.preferredPeriodIndices || []));
  const effectiveAvoidSameSubj = typeof reqConstraintConfig?.avoidSameSubjectSameDay === 'boolean'
    ? reqConstraintConfig.avoidSameSubjectSameDay
    : (typeof reqParams?.avoidSameSubjectSameDay === 'boolean'
      ? reqParams.avoidSameSubjectSameDay
      : (dbSettings.constraintConfig?.avoidSameSubjectSameDay !== false));

  const effectiveConstraintConfig = {
    weights: effectiveWeights,
    maxConsecutivePeriods: effectiveMaxConsec,
    maxConsecutiveStudentPeriods: effectiveMaxStudentConsec,
    preferredTimeWindow: effectivePrefWindow,
    preferredPeriodIndices: effectivePrefPeriods,
    avoidSameSubjectSameDay: effectiveAvoidSameSubj
  };

  const settings = {
    ...dbSettings,
    constraintConfig: effectiveConstraintConfig
  };

  const customTimeLimit = parseInt(reqParams?.timeLimitMs, 10) || dbSettings.engineDefaults?.backtrackingTimeLimitMs || 10000;
  const customNodeLimit = parseInt(reqParams?.nodeLimit, 10) || dbSettings.engineDefaults?.backtrackingNodeLimit || 500000;

  return {
    settings,
    effectiveConstraintConfig,
    customTimeLimit,
    customNodeLimit
  };
}

function scoreCandidate(cand, weights = {}) {
  // Higher is better for first tuple elements, lower congestion penalty for tie-breakers
  const isValid = cand.validationStatus !== 'INVALID' && cand.hardViolationsCount === 0 ? 1 : 0;
  const isComplete = cand.validationStatus === 'VALID_COMPLETE' ? 1 : 0;
  const isNonGreedy = cand.algorithm !== 'greedy' ? 1 : 0;
  const scheduled = cand.scheduledCount || 0;
  const wGaps = typeof weights?.gaps === 'number' ? weights.gaps : 1;
  const wWorkload = typeof weights?.workloadBalance === 'number' ? weights.workloadBalance : 1;
  const wConsec = typeof weights?.consecutiveTeaching === 'number' ? weights.consecutiveTeaching : 1;
  const wPref = typeof weights?.preferredSlots === 'number' ? weights.preferredSlots : 1;
  const wDist = typeof weights?.distribution === 'number' ? weights.distribution : 1;
  const wEarlyLate = typeof weights?.earlyLate === 'number' ? weights.earlyLate : 1;

  const softPenalty =
    ((cand.softMetrics?.dailyDistributionStdDev || 0) * 15 * wDist) +
    ((cand.softMetrics?.maxSectionDailyLoad || 0) * 4 * wDist) +
    ((cand.softMetrics?.facultyLoadStdDev || 0) * 8 * wWorkload) +
    ((cand.softMetrics?.teacherBackToBackCount || 0) * 5 * wConsec) +
    ((cand.softMetrics?.sectionConsecutiveOverloadCount || 0) * 4 * wConsec) +
    ((cand.softMetrics?.preferredSlotMisses || 0) * 2.5 * wPref) +
    ((cand.softMetrics?.sameSubjectSameDayCount || 0) * 12) +
    ((cand.softMetrics?.studentIdleGapCount || 0) * 1.5 * wGaps) +
    ((cand.softMetrics?.peakConcurrentClasses || 0) * 0.25 * wEarlyLate);
  const algoPriority = ALGO_TIE_PRIORITY[cand.algorithm] ?? 4;
  const runtime = cand.runtimeMs || 999999;

  return { isValid, isComplete, isNonGreedy, scheduled, softPenalty, algoPriority, runtime };
}

function selectBestCandidate(candidates, weights = {}) {
  if (!candidates || candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => {
    const sa = scoreCandidate(a, weights);
    const sb = scoreCandidate(b, weights);
    if (sb.isValid !== sa.isValid) return sb.isValid - sa.isValid;
    if (sb.isComplete !== sa.isComplete) return sb.isComplete - sa.isComplete;
    if (sb.isNonGreedy !== sa.isNonGreedy) return sb.isNonGreedy - sa.isNonGreedy;
    if (sb.scheduled !== sa.scheduled) return sb.scheduled - sa.scheduled;
    if (Math.abs(sa.softPenalty - sb.softPenalty) > 0.5) return sa.softPenalty - sb.softPenalty;
    if (sa.algoPriority !== sb.algoPriority) return sa.algoPriority - sb.algoPriority;
    return sa.runtime - sb.runtime;
  });
  return sorted[0];
}

// All generate endpoints require authentication
router.use(requireAuth);

/**
 * POST /api/generate/auto
 * User-facing (and Admin-usable) endpoint:
 * Automatically runs available algorithms internally on the user's workspace data,
 * picks the best valid schedule, saves a clean timetable record, and returns ONLY
 * the timetable without exposing algorithm names or internal benchmark metrics.
 */
router.post('/auto', async (req, res) => {
  try {
    const routeStartMs = Date.now();
    const { sectionIds: rawIds, title, strategy, constraintConfig: reqConstraintConfig, params: reqParams } = req.body || {};
    const { settings: dbSettings, sections, teachers, rooms, subjects, sectionIds } = await prepareData(rawIds, req.ownerId);

    const { settings, effectiveConstraintConfig, customTimeLimit, customNodeLimit } = buildEffectiveHyperparams(
      dbSettings,
      reqConstraintConfig,
      reqParams
    );

    const requestedStrategy = ['graph-coloring', 'combined', 'backtracking', 'greedy'].includes(strategy)
      ? strategy
      : 'auto';
    const primaryAlgorithms = requestedStrategy === 'auto'
      ? ['graph-coloring', 'combined', 'backtracking']
      : [requestedStrategy];
    const candidates = [];

    const evaluateCandidate = async (algo) => {
      try {
        const binaryName = algo === 'backtracking' ? 'backtracking'
                         : algo === 'graph-coloring' ? 'graph-coloring'
                         : (algo === 'combined' || algo === 'hybrid') ? 'combined'
                         : 'scheduler';

        if (!verifyBinaryExists(binaryName)) return;

        const remainingBudgetMs = Math.max(800, 6000 - (Date.now() - routeStartMs));
        const engineInput = {
          mode: 'schedule',
          algorithm: algo,
          params: algo === 'backtracking'
            ? {
                timeLimitMs: Math.min(customTimeLimit, remainingBudgetMs),
                nodeLimit: Math.min(customNodeLimit, 250000),
                ...effectiveConstraintConfig
              }
            : {
                ...effectiveConstraintConfig
              },
          settings,
          sections,
          teachers,
          rooms,
          subjects
        };

        const scheduleResult = await runEngine(binaryName, engineInput);
        const validatorInput = {
          ...engineInput,
          mode: 'validate',
          assignments: scheduleResult.assignments,
          unscheduled: scheduleResult.unscheduled
        };
        const validationResult = await runEngine('validator', validatorInput);

        const softMetrics = computeSoftMetrics(scheduleResult.assignments, {
          sections,
          teachers,
          subjects,
          periods: settings.periods,
          dayTimings: settings.dayTimings,
          workingDays: settings.workingDays,
          maxConsecutivePeriods: effectiveConstraintConfig.maxConsecutivePeriods,
          maxConsecutiveStudentPeriods: effectiveConstraintConfig.maxConsecutiveStudentPeriods,
          preferredPeriodIndices: effectiveConstraintConfig.preferredPeriodIndices,
          numDays: settings.workingDays ? settings.workingDays.length : 5
        });

        const scheduledCount = scheduleResult.assignments?.length || 0;
        const unscheduledCount = scheduleResult.unscheduled?.length || 0;

        candidates.push({
          algorithm: algo,
          engineInput,
          scheduleResult,
          validationResult,
          softMetrics,
          scheduledCount,
          unscheduledCount,
          runtimeMs: scheduleResult.metrics?.algorithmTimeMs || 0,
          validationStatus: validationResult.validationStatus,
          hardViolationsCount: validationResult.violations?.length || 0
        });
      } catch (algoErr) {
        console.warn(`Auto-generation skipped '${algo}':`, algoErr.message);
      }
    };

    for (const algo of primaryAlgorithms) {
      const elapsedMs = Date.now() - routeStartMs;
      const hasValidComplete = candidates.some(c => c.validationStatus === 'VALID_COMPLETE');
      if (candidates.length > 0 && ((hasValidComplete && elapsedMs >= 5500) || elapsedMs >= 7000)) {
        break;
      }
      await evaluateCandidate(algo);
    }

    // Only use greedy as a last resort if none of graph-coloring, combined, or backtracking generated a valid timetable
    if (requestedStrategy === 'auto') {
      const hasPrimaryValid = candidates.some(
        c => c.validationStatus !== 'INVALID' && c.hardViolationsCount === 0 && c.scheduledCount > 0
      );
      if (!hasPrimaryValid) {
        await evaluateCandidate('greedy');
      }
    }

    const best = selectBestCandidate(candidates, settings.constraintConfig?.weights || {});
    if (!best) {
      return res.status(500).json(envelope(false, null, {
        code: 'E_GENERATION_FAILED',
        message: 'Could not generate a timetable from the provided data. Please verify rooms, faculty, and subjects.'
      }));
    }

    const inputHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(best.engineInput))
      .digest('hex');

    // Record internal run for admin/system tracking
    const algoRun = await AlgorithmRun.create({
      ownerId: req.ownerId,
      algorithm: best.algorithm,
      parameters: {},
      inputHash,
      engineStatus: best.scheduleResult.searchStatus || 'COMPLETED',
      metrics: best.scheduleResult.metrics,
      validationStatus: best.validationStatus,
      assignments: best.scheduleResult.assignments || [],
      unscheduled: best.scheduleResult.unscheduled || [],
      createdAt: new Date()
    });

    const scopeLabel = Array.isArray(rawIds) && rawIds.length === 1 && sections[0]
      ? sections[0].name
      : `${sections.length} Section${sections.length > 1 ? 's' : ''}`;

    const defaultTitle = (title && String(title).trim())
      ? String(title).trim()
      : `Timetable — ${scopeLabel} (${new Date().toLocaleDateString()})`;

    const totalSessions = best.scheduledCount + best.unscheduledCount;

    const safeSettings = {
      workingDays: settings.workingDays,
      periods: settings.periods,
      dayTimings: settings.dayTimings,
      dayTemplates: settings.dayTemplates || []
    };

    const timetableDoc = await PinnedTimetable.create({
      userId: req.user._id,
      title: defaultTitle,
      isPinned: false,
      scope: Array.isArray(rawIds) && rawIds.length > 0 ? 'CUSTOM' : 'ALL',
      validationStatus: best.validationStatus || 'VALID_COMPLETE',
      summary: {
        totalSections: sections.length,
        scheduledCount: best.scheduledCount,
        unscheduledCount: best.unscheduledCount,
        totalSessions
      },
      assignments: best.scheduleResult.assignments || [],
      unscheduled: best.scheduleResult.unscheduled || [],
      snapshot: {
        sections,
        teachers,
        rooms,
        subjects,
        settings: safeSettings
      },
      internalRunId: algoRun._id,
      createdAt: new Date()
    });

    // Return clean response with ZERO algorithm names or internal benchmark stats
    return res.json(envelope(true, {
      timetableId: timetableDoc._id,
      title: timetableDoc.title,
      isPinned: timetableDoc.isPinned,
      status: 'GENERATED',
      validationStatus: timetableDoc.validationStatus,
      summary: timetableDoc.summary,
      assignments: timetableDoc.assignments,
      unscheduled: timetableDoc.unscheduled,
      snapshot: timetableDoc.snapshot,
      createdAt: timetableDoc.createdAt
    }, null));
  } catch (err) {
    console.error('Auto generate error:', err);
    return res.status(500).json(envelope(false, null, {
      code: 'E_INTERNAL', message: err.message
    }));
  }
});

// =========================================================================
// ADMIN-ONLY ALGORITHM BENCHMARK & INDIVIDUAL ENGINE ENDPOINTS
// =========================================================================

/**
 * GET /api/generate/comparisons (Admin Only)
 */
router.get('/comparisons', requireAdmin, async (req, res) => {
  try {
    const list = await Comparison.find().sort({ createdAt: -1 }).limit(20).lean();
    return res.json(envelope(true, list));
  } catch (err) {
    return res.status(500).json(envelope(false, null, { code: 'E_INTERNAL', message: err.message }));
  }
});

/**
 * POST /api/generate/compare (Admin Only)
 */
router.post('/compare', requireAdmin, async (req, res) => {
  try {
    const { sectionIds: rawIds, params, constraintConfig: reqConstraintConfig } = req.body || {};
    const { settings: dbSettings, sections, teachers, rooms, subjects, sectionIds } = await prepareData(rawIds, req.ownerId);
    const { settings, effectiveConstraintConfig, customTimeLimit, customNodeLimit } = buildEffectiveHyperparams(
      dbSettings,
      reqConstraintConfig,
      params
    );

    const algorithms = ['greedy', 'backtracking', 'graph-coloring', 'combined'];
    const comparisonResults = [];
    const comparisonDocId = new mongoose.Types.ObjectId();

    for (const algo of algorithms) {
      const binaryName = algo === 'backtracking' ? 'backtracking'
                       : algo === 'graph-coloring' ? 'graph-coloring'
                       : (algo === 'combined' || algo === 'hybrid') ? 'combined'
                       : 'scheduler';

      if (!verifyBinaryExists(binaryName)) {
        throw new Error(`${binaryName} binary not found. Run npm run build:engine`);
      }

      const effectiveAlgoParams = {
        ...(params || {}),
        timeLimitMs: customTimeLimit,
        nodeLimit: customNodeLimit,
        ...effectiveConstraintConfig
      };

      const engineInput = {
        mode: 'schedule',
        algorithm: algo,
        params: effectiveAlgoParams,
        settings,
        sections,
        teachers,
        rooms,
        subjects
      };

      const inputHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(engineInput))
        .digest('hex');

      const scheduleResult = await runEngine(binaryName, engineInput);

      const validatorInput = {
        ...engineInput,
        mode: 'validate',
        assignments: scheduleResult.assignments,
        unscheduled: scheduleResult.unscheduled
      };
      const validationResult = await runEngine('validator', validatorInput);

      const softMetrics = computeSoftMetrics(scheduleResult.assignments, {
        sections,
        teachers,
        subjects,
        periods: settings.periods,
        dayTimings: settings.dayTimings,
        workingDays: settings.workingDays,
        maxConsecutivePeriods: effectiveConstraintConfig.maxConsecutivePeriods,
        maxConsecutiveStudentPeriods: effectiveConstraintConfig.maxConsecutiveStudentPeriods,
        preferredPeriodIndices: effectiveConstraintConfig.preferredPeriodIndices,
        numDays: settings.workingDays ? settings.workingDays.length : 5
      });

      const algoRun = await AlgorithmRun.create({
        ownerId: req.ownerId,
        algorithm: algo,
        parameters: effectiveAlgoParams,
        inputHash,
        engineStatus: scheduleResult.searchStatus || 'UNKNOWN',
        metrics: scheduleResult.metrics,
        validationStatus: validationResult.validationStatus,
        assignments: scheduleResult.assignments || [],
        unscheduled: scheduleResult.unscheduled || [],
        comparisonId: comparisonDocId,
        createdAt: new Date()
      });

      const scheduledCount = scheduleResult.assignments?.length || 0;
      const unscheduledCount = scheduleResult.unscheduled?.length || 0;
      const totalCount = scheduledCount + unscheduledCount;
      const completionRate = totalCount > 0 ? (scheduledCount / totalCount) * 100 : 0;

      comparisonResults.push({
        algorithm: algo,
        algorithmRunId: algoRun._id,
        runtimeMs: scheduleResult.metrics?.algorithmTimeMs || 0,
        scheduledCount,
        unscheduledCount,
        completionRate: Math.round(completionRate * 10) / 10,
        searchNodes: scheduleResult.metrics?.searchNodes ?? null,
        backtracks: scheduleResult.metrics?.backtrackCount ?? null,
        colorsUsed: scheduleResult.metrics?.colorsUsed ?? null,
        validationStatus: validationResult.validationStatus,
        hardViolationsCount: validationResult.violations?.length || 0,
        softMetrics,
        assignments: scheduleResult.assignments,
        unscheduled: scheduleResult.unscheduled
      });
    }

    let fastest = comparisonResults[0].algorithm;
    let minTime = comparisonResults[0].runtimeMs;
    let highestCompletion = comparisonResults[0].algorithm;
    let maxCompletion = comparisonResults[0].completionRate;
    let bestDist = comparisonResults[0].algorithm;
    let minPenalty = 999999;

    for (const r of comparisonResults) {
      if (r.runtimeMs < minTime) {
        minTime = r.runtimeMs;
        fastest = r.algorithm;
      }
      if (r.completionRate > maxCompletion) {
        maxCompletion = r.completionRate;
        highestCompletion = r.algorithm;
      }
      const penalty = (r.softMetrics?.sameSubjectSameDayCount || 0) * 10 + (r.softMetrics?.studentIdleGapCount || 0);
      if (penalty < minPenalty) {
        minPenalty = penalty;
        bestDist = r.algorithm;
      }
    }

    const compDoc = await Comparison.create({
      _id: comparisonDocId,
      scope: rawIds && rawIds.length > 0 ? 'CUSTOM' : 'ALL',
      sectionIds,
      sectionCount: sections.length,
      totalSessions: subjects.length > 0 ? comparisonResults[0].scheduledCount + comparisonResults[0].unscheduledCount : 0,
      runs: comparisonResults.map(r => ({
        algorithm: r.algorithm,
        algorithmRunId: r.algorithmRunId,
        runtimeMs: r.runtimeMs,
        scheduledCount: r.scheduledCount,
        unscheduledCount: r.unscheduledCount,
        completionRate: r.completionRate,
        searchNodes: r.searchNodes,
        backtracks: r.backtracks,
        colorsUsed: r.colorsUsed,
        validationStatus: r.validationStatus,
        softMetrics: r.softMetrics
      })),
      winners: {
        fastest,
        highestCompletion,
        bestDistribution: bestDist
      },
      createdAt: new Date()
    });

    return res.json(envelope(true, {
      comparisonId: compDoc._id,
      sectionCount: sections.length,
      totalSessions: compDoc.totalSessions,
      winners: compDoc.winners,
      runs: comparisonResults
    }, null));

  } catch (err) {
    console.error('Comparison error:', err);
    return res.status(500).json(envelope(false, null, {
      code: 'E_INTERNAL', message: err.message
    }));
  }
});

/**
 * POST /api/generate/:algorithm (Admin Only)
 */
router.post('/:algorithm', requireAdmin, async (req, res) => {
  try {
    const { algorithm } = req.params;
    const { sectionIds: rawIds, params, constraintConfig: reqConstraintConfig } = req.body || {};

    const { settings: dbSettings, sections, teachers, rooms, subjects } = await prepareData(rawIds, req.ownerId);
    const { settings, effectiveConstraintConfig, customTimeLimit, customNodeLimit } = buildEffectiveHyperparams(
      dbSettings,
      reqConstraintConfig,
      params
    );

    const binaryName = algorithm === 'backtracking' ? 'backtracking'
                     : algorithm === 'graph-coloring' ? 'graph-coloring'
                     : (algorithm === 'combined' || algorithm === 'hybrid') ? 'combined'
                     : 'scheduler';

    if (!verifyBinaryExists(binaryName)) {
      throw new Error(`${binaryName} binary not found. Run: npm run build:engine`);
    }

    const effectiveParams = {
      ...(params || {}),
      timeLimitMs: customTimeLimit,
      nodeLimit: customNodeLimit,
      ...effectiveConstraintConfig
    };

    const engineInput = {
      mode: 'schedule',
      algorithm,
      params: effectiveParams,
      settings,
      sections,
      teachers,
      rooms,
      subjects
    };

    const inputHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(engineInput))
      .digest('hex');

    const scheduleResult = await runEngine(binaryName, engineInput);

    const validatorInput = {
      ...engineInput,
      mode: 'validate',
      assignments: scheduleResult.assignments,
      unscheduled: scheduleResult.unscheduled
    };
    const validationResult = await runEngine('validator', validatorInput);

    const softMetrics = computeSoftMetrics(scheduleResult.assignments, {
      sections,
      teachers,
      subjects,
      periods: settings.periods,
      dayTimings: settings.dayTimings,
      workingDays: settings.workingDays,
      maxConsecutivePeriods: effectiveConstraintConfig.maxConsecutivePeriods,
      maxConsecutiveStudentPeriods: effectiveConstraintConfig.maxConsecutiveStudentPeriods,
      preferredPeriodIndices: effectiveConstraintConfig.preferredPeriodIndices,
      numDays: settings.workingDays ? settings.workingDays.length : 5
    });

    const algoRun = await AlgorithmRun.create({
      ownerId: req.ownerId,
      algorithm,
      parameters: effectiveParams,
      inputHash,
      engineStatus: scheduleResult.searchStatus || 'UNKNOWN',
      metrics: scheduleResult.metrics,
      validationStatus: validationResult.validationStatus,
      assignments: scheduleResult.assignments || [],
      unscheduled: scheduleResult.unscheduled || [],
      createdAt: new Date()
    });

    return res.json(envelope(true, {
      algorithmRunId: algoRun._id,
      schedule: scheduleResult,
      validation: validationResult,
      softMetrics
    }, null));

  } catch (err) {
    console.error('Generate route error:', err);
    return res.status(500).json(envelope(false, null, {
      code: 'E_INTERNAL', message: err.message
    }));
  }
});

module.exports = router;
