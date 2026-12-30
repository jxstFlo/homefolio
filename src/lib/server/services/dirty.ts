// The net worth history (snapshots) is rebuilt lazily: every change to accounts, bookings,
// trades or prices marks it as outdated, and the next page that needs it rebuilds it.
const store = globalThis as typeof globalThis & { __finanzenSnapshotsDirty?: boolean };

export function markSnapshotsDirty(): void {
	store.__finanzenSnapshotsDirty = true;
}

export function areSnapshotsDirty(): boolean {
	return store.__finanzenSnapshotsDirty !== false;
}

export function markSnapshotsClean(): void {
	store.__finanzenSnapshotsDirty = false;
}
