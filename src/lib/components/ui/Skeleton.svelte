<script lang="ts">
	interface Props {
		class?: string;
	}

	let { class: className = 'h-5 w-full' }: Props = $props();
</script>

<span class={['skeleton block', className]} aria-hidden="true"></span>
