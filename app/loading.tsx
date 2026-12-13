export default function AppLoading() {
  return (
    <div className="min-h-screen bg-bg flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-primary" />
        <span className="text-xs font-semibold text-ink-muted">Memuat Enaknyo...</span>
      </div>
    </div>
  );
}
