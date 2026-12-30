export const de = {
	budgetOver: (name: string) => `Budget „${name}“ überschritten`,
	budgetUsedUp: (name: string) => `Budget „${name}“ aufgebraucht`,
	budgetAlmost: (name: string) => `Budget „${name}“ fast aufgebraucht`,
	spentOf: (spent: string, available: string) => `${spent} von ${available} ausgegeben`,
	left: (amount: string) => `Noch ${amount} übrig`,
	ordersToday: 'Daueraufträge heute',
	booked: (list: string) => `Gebucht: ${list}.`,
	oneWaiting: (name: string) => `„${name}“ wartet auf deine Bestätigung.`,
	waiting: (count: number) => `${count} Buchungen warten auf deine Bestätigung.`,
	promoEnds: (day: string) => `Aktionszins endet am ${day}`,
	promoText: (account: string, rate: string, day: string, next: string) =>
		`${account}: ${rate} bis ${day}, danach ${next}.`,
	depositEnds: (day: string) => `Festgeld endet am ${day}`,
	depositText: (account: string, total: string) =>
		`${account}: am Ende sind es voraussichtlich ${total}.`,
	test: 'Mitteilungen sind eingerichtet. 👍',
	invalidDevice: 'Ungültige Anmeldung.',
	deviceNotRegistered: 'Das Gerät konnte nicht angemeldet werden.'
};
