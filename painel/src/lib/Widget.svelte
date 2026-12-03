<script lang="ts">
	import { rotuloCategoria, type Materia } from './api.ts';

	let { materias, mancheteId }: { materias: Materia[]; mancheteId: string | null } = $props();
	let manchete = $derived(materias.find((m) => m.id === mancheteId) ?? null);
	let outras = $derived(materias.filter((m) => m.id !== mancheteId).slice(0, 2));
</script>

<section class="previa" aria-labelledby="titulo-previa">
	<h2 id="titulo-previa">Prévia do widget</h2>
	<p class="meta">Aproximação de tamanho e hierarquia. Arte do Red e horário vêm na etapa do Android.</p>

	<p class="rotulo">Compacto · 2×2</p>
	<div class="w compacto" role="img" aria-label="Prévia do widget compacto: {manchete?.titulo || 'sem manchete'}">
		<div class="topo">
			<span class="avatar" aria-hidden="true">R</span>
			{#if manchete}
				<span class="selo cat-{manchete.categoria}">{rotuloCategoria(manchete.categoria)}</span>
				{#if manchete.status === 'rumor'}<span class="selo rumor">Rumor</span>{/if}
			{/if}
		</div>
		<p class="titulo">{manchete ? manchete.titulo || 'Sem título' : 'Escolha a manchete'}</p>
	</div>

	<p class="rotulo">Largo · 4×2</p>
	<div class="w largo" role="img" aria-label="Prévia do widget largo">
		<div class="lado">
			<span class="avatar grande" aria-hidden="true">R</span>
		</div>
		<div class="corpo">
			{#if manchete}
				<p class="fala">{manchete.chamada || '…'}</p>
				<div class="linha">
					<span class="selo cat-{manchete.categoria}">{rotuloCategoria(manchete.categoria)}</span>
					{#if manchete.status === 'rumor'}<span class="selo rumor">Rumor</span>{/if}
				</div>
				<p class="titulo">{manchete.titulo || 'Sem título'}</p>
				{#if outras.length}
					<ul>
						{#each outras as m (m.id)}
							<li>
								<span class="cat">{rotuloCategoria(m.categoria)}</span>
								<span class="t">{m.titulo || 'Sem título'}</span>
								{#if m.status === 'rumor'}<span class="selo rumor mini">Rumor</span>{/if}
							</li>
						{/each}
					</ul>
				{/if}
			{:else}
				<p class="titulo">Escolha a manchete</p>
			{/if}
		</div>
	</div>
</section>

<style>
	.previa {
		display: grid;
		gap: 0.5rem;
	}
	h2 {
		font-size: 1.25rem;
	}
	.meta {
		margin: 0 0 0.5rem;
	}
	.rotulo {
		margin: 0.6rem 0 0;
	}
	.w {
		background: #1f1b17;
		color: #f4eee3;
		border-radius: 22px;
		padding: 14px;
		box-shadow: 0 14px 30px -16px rgb(0 0 0 / 0.6);
		overflow: hidden;
	}
	.compacto {
		width: 170px;
		height: 170px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.largo {
		width: min(100%, 350px);
		height: 170px;
		display: flex;
		gap: 12px;
	}
	.topo,
	.linha {
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
	}
	.avatar {
		flex: none;
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--red);
		color: #fff;
		display: grid;
		place-items: center;
		font: 800 15px/1 var(--serif);
	}
	.avatar.grande {
		width: 46px;
		height: 46px;
		font-size: 22px;
	}
	.selo {
		font-size: 9px;
		padding: 3px 5px;
	}
	.selo.rumor {
		box-shadow: none;
		border-width: 1px;
	}
	.titulo {
		margin: 0;
		font: 700 15px/1.2 var(--serif);
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		overflow: hidden;
	}
	.largo .titulo {
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-size: 14px;
		margin-top: 4px;
	}
	.corpo {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.fala {
		margin: 0;
		background: #f4eee3;
		color: #1b1713;
		border-radius: 10px 10px 10px 2px;
		padding: 5px 8px;
		font-size: 11.5px;
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	ul {
		list-style: none;
		margin: 2px 0 0;
		padding: 6px 0 0;
		border-top: 1px solid rgb(244 238 227 / 0.18);
		display: grid;
		gap: 3px;
	}
	li {
		display: flex;
		gap: 6px;
		align-items: center;
		font-size: 11px;
		min-width: 0;
	}
	.cat {
		flex: none;
		color: #ff8a80;
		font-weight: 700;
		text-transform: uppercase;
		font-size: 9px;
		letter-spacing: 0.08em;
	}
	.t {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mini {
		flex: none;
		font-size: 8px;
		padding: 2px 4px;
	}
</style>
