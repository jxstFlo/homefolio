<script lang="ts">
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<!-- In privacy mode the bookings are the one area where amounts stay visible. -->
<div class="privacy-exempt">
	{@render children()}
</div>
