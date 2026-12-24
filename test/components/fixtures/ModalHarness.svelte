<script lang="ts">
	import Modal from '$lib/components/Modal.svelte';

	interface Props {
		/** The labels of the buttons in the modal. */
		actions?: string[];
	}

	let { actions = [] }: Props = $props();
	let open = $state(false);
</script>

<button onclick={() => (open = true)}>Open</button>
<button>After</button>

{#if open}
	<Modal title="Result" onclose={() => (open = false)}>
		<p>Content</p>
		{#each actions as action (action)}
			<button>{action}</button>
		{/each}
	</Modal>
{/if}
