<script lang="ts">
	import AmountChangeForm from '#lib/components/AmountChangeForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<AmountChangeForm {data} {form} />
