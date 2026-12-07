<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, naConta, dataLocal, rotuloCategoria, type Edicao, nomeConta } from '#lib/api.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let erro = $state('');
	let criando = $state(false);
	const SITUACAO = { rascunho: 'Rascunho', publicada: 'Publicada', alterada: 'Alterações não publicadas' };
	const manchete = (e: Edicao) => e.materias.find((m) => m.id === e.manchete_id);

	async function nova() {
		criando = true;
		try {
			const e = await api<Edicao>('POST', naConta('/api/editor/edicoes'));
			await goto(`/edicao/${e.id}`);
		} catch (err) {
			erro = (err as Error).message;
		} finally {
			criando = false;
		}
	}
</script>

<div class="pagina">
	<header class="titulo-pagina">
		<div>
			<p class="sobretitulo">Redação{nomeConta(data) ? ` · conta ${nomeConta(data)}` : ''}</p>
			<h1>Edições</h1>
		</div>
		<button type="button" class="botao primario" onclick={nova} disabled={criando}>Nova edição</button>
	</header>

	{#if erro}<p class="aviso erro" role="alert">{erro}</p>{/if}

	{#if data.edicoes.length === 0}
		<p class="vazio">Nenhuma edição ainda. Comece com <strong>Nova edição</strong>.</p>
	{:else}
		<ol class="lista">
			{#each data.edicoes as e (e.id)}
				{@const m = manchete(e)}
				<li class:no-ar={e.no_ar}>
					<div class="info">
						<div class="selos">
							{#if e.no_ar}<span class="selo no-ar">No ar</span>{/if}
							<span class="selo situacao-{e.situacao}">{SITUACAO[e.situacao]}</span>
							{#if m}<span class="selo cat-{m.categoria}">{rotuloCategoria(m.categoria)}</span>{/if}
							{#if m?.status === 'rumor'}<span class="selo rumor">Rumor</span>{/if}
						</div>
						<h2>{m?.titulo || 'Edição sem manchete'}</h2>
						<p class="meta">
							{e.materias.length} {e.materias.length === 1 ? 'matéria' : 'matérias'} · atualizada {dataLocal(e.atualizada_em)}
							{#if e.revisao}· revisão {e.revisao} publicada {dataLocal(e.publicada_em)}{/if}
							· {e.id}
						</p>
					</div>
					<a class="botao" href="/edicao/{e.id}" aria-label="{e.situacao === 'publicada' ? 'Abrir' : 'Retomar'} edição: {m?.titulo || e.id}">{e.situacao === 'publicada' ? 'Abrir' : 'Retomar'}<span class="sr"> edição {m?.titulo || e.id}</span></a>
				</li>
			{/each}
		</ol>
	{/if}
</div>

<style>
	.lista {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
	li {
		display: flex;
		align-items: center;
		gap: 1rem;
		background: var(--cartao);
		border: 1px solid var(--regua);
		border-radius: 8px;
		padding: 1rem 1.25rem;
	}
	li.no-ar {
		border-color: var(--red);
	}
	.info {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 0.35rem;
	}
	.selos {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}
	h2 {
		font-size: 1.35rem;
	}
	.meta {
		margin: 0;
	}
	.vazio {
		border: 2px dashed var(--regua);
		border-radius: 8px;
		padding: 2.5rem;
		text-align: center;
		color: var(--apagado);
	}
</style>
