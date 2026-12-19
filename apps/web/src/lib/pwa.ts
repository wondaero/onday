import { registerSW } from 'virtual:pwa-register';
import { requireServer as requireSupabase } from './supabase';

export function setupPwa(): void {
  if (import.meta.env.DEV) return;
  registerSW({ immediate: true });
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * 주최자 웹 푸시 구독. 반드시 사용자 클릭(버튼) 안에서 호출해야 한다 (iOS 요구사항).
 * 구독 정보는 push_subscriptions에 저장하고, 실제 발송은 Worker가 한다 (TODO).
 */
export async function subscribePush(ownerId: string): Promise<'ok' | 'denied' | 'unsupported' | 'no_key'> {
  const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
  if (!vapid) return 'no_key';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { error } = await requireSupabase()
    .from('push_subscriptions')
    .upsert(
      { owner_id: ownerId, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth, user_agent: navigator.userAgent },
      { onConflict: 'endpoint' },
    );
  if (error) throw error;
  return 'ok';
}
