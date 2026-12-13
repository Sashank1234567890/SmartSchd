import React from 'react';
import Skeleton from 'react-loading-skeleton';

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
        <Skeleton width={160} height={20} className="mb-3" />
        <Skeleton width="55%" height={32} className="mb-2" />
        <Skeleton width="75%" height={16} />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((k) => (
          <div key={k} className="bg-white border border-slate-200 p-5 rounded-xl shadow-xs space-y-2">
            <Skeleton width={36} height={36} borderRadius={8} />
            <Skeleton width="60%" height={12} />
            <Skeleton width="40%" height={28} />
          </div>
        ))}
      </div>
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-3">
        <Skeleton width={220} height={20} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
      <div className="flex items-center justify-between">
        <Skeleton width={220} height={34} />
        <Skeleton width={120} height={34} />
      </div>
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} height={42} />
        ))}
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton width={280} height={28} />
          <Skeleton width={400} height={14} />
        </div>
        <Skeleton width={130} height={36} />
      </div>
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <Skeleton width={160} height={20} />
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map((k) => (
            <Skeleton key={k} width={64} height={36} />
          ))}
        </div>
      </div>
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <Skeleton width={240} height={20} />
        {[1, 2, 3, 4, 5].map((k) => (
          <Skeleton key={k} height={38} />
        ))}
      </div>
    </div>
  );
}

export function ProfileTimetablesSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {[1, 2, 3].map((k) => (
        <div key={k} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex justify-between items-start">
            <Skeleton width="65%" height={20} />
            <Skeleton width={56} height={20} borderRadius={999} />
          </div>
          <div className="flex gap-2">
            <Skeleton width={70} height={22} />
            <Skeleton width={90} height={22} />
            <Skeleton width={100} height={22} />
          </div>
          <Skeleton width="55%" height={14} />
          <div className="pt-3 border-t border-slate-100 flex gap-2">
            <Skeleton containerClassName="flex-1" height={34} />
            <Skeleton width={34} height={34} />
            <Skeleton width={34} height={34} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TimetableDetailSkeleton() {
  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-8">
      <div className="flex items-center justify-between">
        <Skeleton width={160} height={18} />
        <Skeleton width={140} height={18} />
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
        <div className="flex flex-wrap gap-2">
          <Skeleton width={140} height={22} borderRadius={999} />
          <Skeleton width={110} height={22} borderRadius={999} />
        </div>
        <Skeleton width="45%" height={34} />
        <Skeleton width="60%" height={16} />
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap justify-between gap-3">
          <Skeleton width={250} height={36} />
          <Skeleton width={240} height={36} />
          <Skeleton width={220} height={36} />
        </div>
        <Skeleton width="50%" height={26} />
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
        <Skeleton height={44} />
        {[1, 2, 3, 4, 5, 6].map((row) => (
          <div key={row} className="grid grid-cols-6 gap-2">
            {[1, 2, 3, 4, 5, 6].map((col) => (
              <Skeleton key={col} height={74} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TimetableGeneratingSkeleton({ message = 'Building your optimal schedule...' }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="space-y-1.5">
          <Skeleton width={220} height={20} />
          <p className="text-xs font-medium text-slate-500">{message}</p>
        </div>
        <div className="flex gap-2">
          <Skeleton width={96} height={30} borderRadius={999} />
          <Skeleton width={110} height={30} borderRadius={999} />
        </div>
      </div>
      <div className="space-y-2.5">
        <Skeleton height={40} />
        {[1, 2, 3, 4, 5].map((row) => (
          <div key={row} className="grid grid-cols-6 gap-2">
            {[1, 2, 3, 4, 5, 6].map((col) => (
              <Skeleton key={col} height={64} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
