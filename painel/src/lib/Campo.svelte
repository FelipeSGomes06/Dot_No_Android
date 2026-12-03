<script lang="ts">
	interface Props {
		id: string;
		rotulo: string;
		/** complemento só para leitores de tela/automação, ex.: "da matéria 2" */
		contexto?: string;
		valor: string;
		max: number;
		tipo?: 'texto' | 'area' | 'url';
		dica?: string;
		erro?: string;
	}
	let { id, rotulo, contexto = '', valor = $bindable(), max, tipo = 'texto', dica, erro }: Props = $props();
	let tamanho = $derived([...valor].length);
	let nome = $derived(contexto ? `${rotulo} ${contexto}` : rotulo);
	let descrito = $derived([erro && `${id}-erro`, dica && `${id}-dica`].filter(Boolean).join(' ') || undefined);
</script>

<div class="campo">
	<div class="topo">
		<label for={id}>{rotulo}{#if contexto}<span class="sr"> {contexto}</span>{/if}</label>
		<span class="contador" class:excedeu={tamanho > max} aria-hidden="true">{tamanho}/{max}</span>
	</div>
	{#if tipo === 'area'}
		<textarea {id} rows="4" bind:value={valor} aria-label={nome} aria-invalid={erro ? 'true' : undefined} aria-describedby={descrito}></textarea>
	{:else if tipo === 'url'}
		<input {id} type="url" inputmode="url" placeholder="https://" bind:value={valor} aria-label={nome} aria-invalid={erro ? 'true' : undefined} aria-describedby={descrito} />
	{:else}
		<input {id} type="text" bind:value={valor} aria-label={nome} aria-invalid={erro ? 'true' : undefined} aria-describedby={descrito} />
	{/if}
	{#if dica}<p class="dica" id="{id}-dica">{dica}</p>{/if}
	{#if erro}<p class="erro" id="{id}-erro">{erro}</p>{/if}
</div>

<style>
	.topo {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.5rem;
	}
	.contador {
		font: 0.72rem var(--mono);
		color: var(--apagado);
	}
	.contador.excedeu {
		color: var(--red);
		font-weight: 700;
	}
	.dica,
	.erro {
		margin: 0.3rem 0 0;
		font-size: 0.8rem;
		color: var(--apagado);
	}
	.erro {
		color: var(--red-escuro);
		font-weight: 600;
	}
</style>
