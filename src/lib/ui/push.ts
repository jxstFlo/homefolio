// Browser side of push notifications. On the iPhone they only work in the app that was added
// to the Home Screen (iOS 16.4 or newer).

import { t } from '#lib/i18n/notifications/index.ts';

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

function isIos(): boolean {
	return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
	return (
		window.matchMedia('(display-mode: standalone)').matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
	if (!('serviceWorker' in navigator)) return null;
	const existing = await navigator.serviceWorker.getRegistration();
	return existing ?? navigator.serviceWorker.register('/service-worker.js');
}

export async function pushState(): Promise<PushState> {
	if (typeof window === 'undefined') return 'unsupported';
	if (isIos() && !isStandalone()) return 'needs-install';
	if (!('PushManager' in window) || typeof Notification === 'undefined') return 'unsupported';
	if (Notification.permission === 'denied') return 'denied';
	const reg = await registration();
	const subscription = await reg?.pushManager.getSubscription();
	if (!subscription) return 'off';
	const response = await fetch(`/api/push?endpoint=${encodeURIComponent(subscription.endpoint)}`);
	const data = (await response.json()) as { registered: boolean };
	return data.registered ? 'on' : 'off';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
	const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
	const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** Asks for permission (must be called from a tap) and registers this device. */
export async function enablePush(): Promise<PushState> {
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
	const reg = await registration();
	if (!reg) return 'unsupported';
	await navigator.serviceWorker.ready;
	const { publicKey } = (await (await fetch('/api/push')).json()) as { publicKey: string };
	const subscription =
		(await reg.pushManager.getSubscription()) ??
		(await reg.pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: keyBytes(publicKey)
		}));
	const response = await fetch('/api/push', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(subscription.toJSON())
	});
	if (!response.ok) throw new Error(t.deviceNotRegistered);
	return 'on';
}

export async function disablePush(): Promise<PushState> {
	const reg = await registration();
	const subscription = await reg?.pushManager.getSubscription();
	if (subscription) {
		await fetch('/api/push', {
			method: 'DELETE',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ endpoint: subscription.endpoint })
		});
		await subscription.unsubscribe();
	}
	return 'off';
}

/** Number on the app icon: bookings that wait for confirmation. */
export function updateAppBadge(count: number): void {
	const nav = navigator as Navigator & {
		setAppBadge?: (count?: number) => Promise<void>;
		clearAppBadge?: () => Promise<void>;
	};
	const action = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.();
	action?.catch(() => undefined);
}
