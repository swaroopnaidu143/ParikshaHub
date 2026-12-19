export type Role = 'candidate' | 'board' | 'finance' | 'scanner' | 'expert' | 'reviewer' | 'department';
export type Session = { token: string; user: { role: Role; id: string } };

export async function api<T>(path: string, token?: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method, headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  if (!response.ok) throw new Error(result.issues?.map((issue: { message: string }) => issue.message).join('. ') || result.error || 'Request failed');
  return result as T;
}

export function image(file: File) {
  return new Promise<{ mime: string; data: string }>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image'));
    reader.onload = () => resolve({ mime: file.type, data: String(reader.result).split(',')[1] ?? '' });
    reader.readAsDataURL(file);
  });
}
