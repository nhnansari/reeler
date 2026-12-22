export function ActivityBar({ value, label }: { value?: number; label: string }) {
  const measured = value !== undefined && value > 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={measured ? value : undefined}
      className="h-1.5 overflow-hidden rounded-full bg-zinc-800"
    >
      <div
        className={`h-full rounded-full bg-violet-400 ${measured ? 'motion-safe:transition-[width]' : 'activity-pulse'}`}
        style={{ width: measured ? `${value}%` : '35%' }}
      />
    </div>
  );
}
