/** Keep editor destinations current when organization settings change in another tab. */
export function subscribeRoutingRefresh(refresh: () => void) {
  const refreshVisible = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  window.addEventListener('focus', refreshVisible);
  window.addEventListener('online', refreshVisible);
  document.addEventListener('visibilitychange', refreshVisible);
  const timer = window.setInterval(refreshVisible, 30_000);
  return () => {
    window.removeEventListener('focus', refreshVisible);
    window.removeEventListener('online', refreshVisible);
    document.removeEventListener('visibilitychange', refreshVisible);
    window.clearInterval(timer);
  };
}
