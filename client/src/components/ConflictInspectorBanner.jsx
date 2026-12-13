import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  ArrowLeftRight,
  User,
  DoorOpen,
  Building,
  Clock,
  X
} from 'lucide-react';

export default function ConflictInspectorBanner({
  swapAlert,
  selectedSlot,
  onCancelSelection,
  onClearAlert,
  onInspectEntity
}) {
  if (!swapAlert) return null;

  const conflicts = swapAlert.conflicts || [];

  // Rich conflict breakdown card when move/swap fails
  if (swapAlert.type === 'error' && conflicts.length > 0) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-3 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start space-x-2.5">
            <div className="p-2 rounded-xl bg-rose-100 text-rose-700 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-rose-950">
                Move Blocked — {conflicts.length} Conflict{conflicts.length > 1 ? 's' : ''} Detected
              </h4>
              <p className="text-xs text-rose-700 mt-0.5">{swapAlert.message}</p>
            </div>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            {selectedSlot && onCancelSelection && (
              <button
                onClick={onCancelSelection}
                className="px-2.5 py-1 text-xs font-bold text-rose-800 bg-white border border-rose-200 hover:bg-rose-100 rounded-lg cursor-pointer"
              >
                Clear Selection
              </button>
            )}
            {onClearAlert && (
              <button
                onClick={onClearAlert}
                className="p-1 text-rose-500 hover:text-rose-800 rounded-lg cursor-pointer"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {conflicts.map((c, idx) => (
            <div key={idx} className="bg-white border border-rose-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                  <span>{c.rule}</span>
                  <span>&bull;</span>
                  <span>{c.category}</span>
                </span>
                {c.dayName && c.periodLabel && (
                  <span className="text-[10.5px] font-mono font-semibold text-slate-500 flex items-center space-x-1">
                    <Clock className="w-3 h-3" />
                    <span>{c.dayName} {c.periodLabel}</span>
                  </span>
                )}
              </div>

              <div className="text-xs font-bold text-slate-900">{c.title}</div>
              <p className="text-[11.5px] text-slate-600 leading-relaxed">{c.message}</p>

              {c.conflictingAssignment && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <div className="text-slate-700">
                    <span className="font-bold text-slate-900">Clashing Class:</span>{' '}
                    <span className="font-mono font-semibold">{c.conflictingAssignment.subjectCode}</span>{' '}
                    ({c.conflictingAssignment.sectionName} &bull; {c.conflictingAssignment.teacherName} &bull; {c.conflictingAssignment.roomName})
                  </div>

                  {onInspectEntity && (
                    <div className="flex items-center space-x-1.5">
                      {c.entityType === 'teacher' && c.conflictingAssignment.teacherId && (
                        <button
                          onClick={() => onInspectEntity('teacher', c.conflictingAssignment.teacherId)}
                          className="inline-flex items-center space-x-1 px-2 py-0.5 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded text-[10.5px] font-bold cursor-pointer"
                        >
                          <User className="w-3 h-3" />
                          <span>Check Teacher</span>
                        </button>
                      )}
                      {c.entityType === 'room' && c.conflictingAssignment.roomId && (
                        <button
                          onClick={() => onInspectEntity('room', c.conflictingAssignment.roomId)}
                          className="inline-flex items-center space-x-1 px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded text-[10.5px] font-bold cursor-pointer"
                        >
                          <DoorOpen className="w-3 h-3" />
                          <span>Check Room</span>
                        </button>
                      )}
                      {c.conflictingAssignment.sectionId && (
                        <button
                          onClick={() => onInspectEntity('section', c.conflictingAssignment.sectionId)}
                          className="inline-flex items-center space-x-1 px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded text-[10.5px] font-bold cursor-pointer"
                        >
                          <Building className="w-3 h-3" />
                          <span>Check {c.conflictingAssignment.sectionName}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Standard Info / Success / Simple Error Banner
  return (
    <div
      className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
        swapAlert.type === 'success'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : swapAlert.type === 'error'
          ? 'bg-rose-50 border-rose-200 text-rose-800'
          : 'bg-sky-50 border-sky-200 text-sky-800'
      }`}
    >
      <div className="flex items-center space-x-2">
        {swapAlert.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
        {swapAlert.type === 'error' && <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
        {swapAlert.type === 'info' && <ArrowLeftRight className="w-4 h-4 text-sky-600 shrink-0" />}
        <span className="font-medium">{swapAlert.message}</span>
      </div>
      {selectedSlot && onCancelSelection && (
        <button
          onClick={onCancelSelection}
          className="text-xs underline font-semibold cursor-pointer hover:opacity-75 shrink-0"
        >
          Cancel Selection
        </button>
      )}
    </div>
  );
}
