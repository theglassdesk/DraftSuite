export async function showAlert(
  message: string,
  options?: { title?: string; type?: 'info' | 'warning' | 'error' }
): Promise<void> {
  if (typeof window !== 'undefined' && window.electronAPI?.showMessageBox) {
    await window.electronAPI.showMessageBox({
      type: options?.type ?? 'info',
      title: options?.title ?? 'DraftSuite',
      message,
      buttons: ['OK'],
      defaultId: 0,
    });
    return;
  }
  if (typeof window !== 'undefined') {
    window.alert(message);
  }
}

export async function showConfirm(
  message: string,
  options?: {
    title?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    type?: 'question' | 'warning';
  }
): Promise<boolean> {
  if (typeof window !== 'undefined' && window.electronAPI?.showMessageBox) {
    const confirmLabel = options?.confirmLabel ?? 'OK';
    const cancelLabel = options?.cancelLabel ?? 'Cancel';
    const result = await window.electronAPI.showMessageBox({
      type: options?.type ?? 'question',
      title: options?.title ?? 'DraftSuite',
      message,
      buttons: [confirmLabel, cancelLabel],
      defaultId: 0,
      cancelId: 1,
    });
    return result.response === 0;
  }
  if (typeof window !== 'undefined') {
    return window.confirm(message);
  }
  return false;
}
