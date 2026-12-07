<script lang="ts">
	import { dataLocal, rotuloCategoria, nomeConta } from '#lib/api.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<div class="pagina">
	<header class="titulo-pagina">
		<div>
			<p class="sobretitulo">Publicações{nomeConta(data) ? ` · conta ${nomeConta(data)}` : ''}</p>
			<h1>Histórico</h1>
		</div>
	</header>

	{#if data.revisoes.length === 0}
		<p class="vazio">Nada publicado ainda. O celular recebe <code>"edicao": null</code> até a primeira publicação.</p>
	{:else}
		<ol class="lista">
			{#each data.revisoes as r (r.id)}
				{@const e = r.edicao}
				{@const m = e.materias.find((x) => x.id === e.manchete_id)}
				<li>
					<details>
						<summary>
							<span class="quando">{dataLocal(e.publicada_em)}</span>
							<span class="titulo">{m?.titulo}</span>
							<span class="selos">
								{#if r.no_ar}<span class="selo no-ar">No ar</span>{/if}
								<span class="meta">revisão {e.revisao} · {e.materias.length} matérias</span>
							</span>
						</summary>
						<div class="detalhe">
							<p class="meta">{e.id} · ETag {r.etag} · publicada {e.publicada_em} (UTC)</p>
							<ol class="materias">
								{#each e.materias as x (x.id)}
									<li>
										<div class="selos">
											{#if x.id === e.manchete_id}<span class="selo manchete">Manchete</span>{/if}
											<span class="selo cat-{x.categoria}">{rotuloCategoria(x.categoria)}</span>
											{#if x.status === 'rumor'}<span class="selo rumor">Rumor</span>{:else}<span class="selo confirmado">Confirmado</span>{/if}
										</div>
										<h3>{x.titulo}</h3>
										<p class="chamada">“{x.chamada}”</p>
										<p>{x.resumo}</p>
										<p class="meta">Fonte: <a href={x.fonte.url} target="_blank" rel="noopener noreferrer">{x.fonte.nome}</a></p>
									</li>
								{/each}
							</ol>
							<a class="botao" href="/edicao/{e.id}">Abrir rascunho desta edição</a>
						</div>
					</details>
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
		border-top: 1px solid var(--regua);
	}
	.lista > li {
		border-bottom: 1px solid var(--regua);
	}
	summary {
		display: grid;
		grid-template-columns: 9rem 1fr auto;
		gap: 1rem;
		align-items: baseline;
		padding: 0.9rem 0.5rem;
		cursor: pointer;
	}
	summary:hover {
		background: var(--papel-2);
	}
	.quando {
		font: 0.85rem var(--mono);
		color: var(--apagado);
	}
	.titulo {
		font: 700 1.1rem/1.25 var(--serif);
	}
	.selos {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		flex-wrap: wrap;
	}
	.detalhe {
		padding: 0 0.5rem 1.25rem 10rem;
		display: grid;
		gap: 1rem;
		justify-items: start;
	}
	@media (max-width: 760px) {
		summary {
			grid-template-columns: 1fr;
			gap: 0.3rem;
		}
		.detalhe {
			padding-left: 0.5rem;
		}
	}
	.materias {
		margin: 0;
		padding-left: 1.2rem;
		display: grid;
		gap: 1rem;
	}
	.materias h3 {
		font-size: 1.1rem;
		margin: 0.35rem 0 0.2rem;
	}
	.materias p {
		margin: 0.2rem 0;
		max-width: 70ch;
	}
	.chamada {
		font-style: italic;
		color: var(--tinta-2);
	}
	.vazio {
		border: 2px dashed var(--regua);
		border-radius: 8px;
		padding: 2.5rem;
		text-align: center;
		color: var(--apagado);
	}
</style>
