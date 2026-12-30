<script lang="ts">
	import { page } from '$app/state';
	import { DEFAULT_APP_ICON, type AppIcon } from '#lib/app-icon.ts';
	import glas from '#lib/assets/app-icons/glas.svg';
	import schriftzug from '#lib/assets/app-icons/schriftzug.svg';
	import euro from '#lib/assets/app-icons/euro.svg';

	interface Props {
		size?: number;
		/** Default: the icon picked in the settings. */
		icon?: AppIcon;
		class?: string;
	}

	let { size = 32, icon, class: className = '' }: Props = $props();

	const IMAGES: Record<AppIcon, string> = { glas, schriftzug, euro };
	// without data of the page (an error page) the default
	const shown = $derived(icon ?? (page.data.appIcon as AppIcon | undefined) ?? DEFAULT_APP_ICON);
</script>

<!-- the corners of an icon on the home screen: 22.5 % -->
<img
	src={IMAGES[shown]}
	width={size}
	height={size}
	alt=""
	draggable="false"
	class={['shrink-0 rounded-[22.5%]', className]}
/>
