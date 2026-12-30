<script lang="ts">
	import AmountList from '#lib/components/AmountList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<AmountList {data} />
