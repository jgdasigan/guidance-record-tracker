export function LoadingStatus({ children }: { children: string }) {
  return <p className="loading-status muted" role="status">{children}</p>
}
