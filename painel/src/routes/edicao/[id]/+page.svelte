<script lang="ts">
	import Editor from '#lib/Editor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#key data.edicao.id}
	<Editor inicial={data.edicao} />
{/key}
