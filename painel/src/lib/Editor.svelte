<script lang="ts">
	import { tick } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import Campo from './Campo.svelte';
	import Widget from './Widget.svelte';
	import { api, CATEGORIAS, ErroApi, dataLocal, novoId, type CampoErro, type Edicao, type Materia } from './api.ts';

	let { inicial }: { inicial: Edicao } = $props();

	// cópia de trabalho; `inicial` só semeia (a página recria o componente ao trocar de edição)
	// svelte-ignore state_referenced_locally
	let edicao = $state(structuredClone(inicial));
	let salvo = $state(serializar());
	let sujo = $derived(serializar() !== salvo);
	let ocupado = $state(false);
	let aviso = $state<{ tipo: 'erro' | 'sucesso'; texto: string; campos?: CampoErro[] } | null>(null);
	let errosCampo = $derived(Object.fromEntries((aviso?.campos ?? []).map((c) => [c.campo, c.mensagem])));
	let manchete = $derived(edicao.materias.find((m) => m.id === edicao.manchete_id));

	const SITUACAO = { rascunho: 'Rascunho', publicada: 'Publicada', alterada: 'Alterações não publicadas' };

	function serializar() {
		return JSON.stringify({ manchete_id: edicao.manchete_id, materias: edicao.materias });
	}

	function aplicar(e: Edicao) {
		edicao = e;
		salvo = serializar();
	}

	function falhou(err: unknown) {
		const e = err as ErroApi;
		aviso = { tipo: 'erro', texto: e.message, campos: e.campos };
	}

	async function adicionar() {
		const m: Materia = {
			id: novoId('mat_'),
			titulo: '',
			chamada: '',
			resumo: '',
			categoria: 'ia',
			status: 'confirmado',
			fonte: { nome: '', url: '' }
		};
		edicao.materias.push(m);
		edicao.manchete_id ??= m.id;
		await tick();
		document.getElementById(`${m.id}-titulo`)?.focus();
	}

	async function mover(i: number, d: -1 | 1) {
		const ms = edicao.materias;
		[ms[i], ms[i + d]] = [ms[i + d], ms[i]];
		const id = ms[i + d].id;
		await tick();
		const alvo = document.getElementById(`${id}-${d < 0 ? 'cima' : 'baixo'}`) as HTMLButtonElement | null;
		(alvo && !alvo.disabled ? alvo : document.getElementById(`${id}-${d < 0 ? 'baixo' : 'cima'}`))?.focus();
	}

	function remover(i: number) {
		const [m] = edicao.materias.splice(i, 1);
		if (edicao.manchete_id === m.id) edicao.manchete_id = null;
	}

	async function salvar(): Promise<boolean> {
		ocupado = true;
		try {
			const e = await api<Edicao>('PUT', `/api/editor/edicoes/${edicao.id}`, {
				versao: edicao.versao,
				manchete_id: edicao.manchete_id,
				materias: $state.snapshot(edicao.materias)
			});
			aplicar(e);
			aviso = { tipo: 'sucesso', texto: `Rascunho salvo às ${dataLocal(e.atualizada_em).split(' ')[1]} (versão ${e.versao}).` };
			return true;
		} catch (err) {
			falhou(err);
			return false;
		} finally {
			ocupado = false;
		}
	}

	async function publicar() {
		if (sujo && !(await salvar())) return;
		ocupado = true;
		try {
			const r = await api<{ repetida: boolean; edicao: Edicao }>('POST', `/api/editor/edicoes/${edicao.id}/publicar`, {
				versao: edicao.versao
			});
			aplicar(r.edicao);
			aviso = {
				tipo: 'sucesso',
				texto: r.repetida
					? `Esta versão já estava publicada (revisão ${r.edicao.revisao}). Nada mudou para os leitores.`
					: `Edição publicada: revisão ${r.edicao.revisao}, ${dataLocal(r.edicao.publicada_em)}. Já está no ar.`
			};
		} catch (err) {
			falhou(err);
		} finally {
			ocupado = false;
		}
	}

	function atalho(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			if (!ocupado) salvar();
		}
	}

	beforeNavigate(({ cancel, type }) => {
		if (sujo && type !== 'leave' && !confirm('Há alterações não salvas neste rascunho. Sair mesmo assim?')) cancel();
	});
</script>

<svelte:window onkeydown={atalho} onbeforeunload={(e) => sujo && e.preventDefault()} />

<div class="pagina">
	<header class="titulo-pagina">
		<div>
			<p class="sobretitulo">Edição</p>
			<h1>{manchete?.titulo || 'Edição sem manchete'}</h1>
			<p class="meta">
				{edicao.id} · versão {edicao.versao} · atualizada {dataLocal(edicao.atualizada_em)}
				{#if edicao.revisao}· revisão {edicao.revisao} publicada {dataLocal(edicao.publicada_em)}{/if}
			</p>
		</div>
		<div class="selos">
			{#if edicao.no_ar}<span class="selo no-ar">No ar</span>{/if}
			<span class="selo situacao-{edicao.situacao}">{SITUACAO[edicao.situacao]}</span>
		</div>
	</header>

	<div class="barra">
		<p class="estado" aria-live="polite">
			{#if ocupado}Enviando…{:else if sujo}Alterações não salvas{:else}Tudo salvo{/if}
		</p>
		<button type="button" class="botao" onclick={salvar} disabled={ocupado || !sujo}>Salvar rascunho</button>
		<button type="button" class="botao primario" onclick={publicar} disabled={ocupado}>Publicar</button>
	</div>

	{#if aviso}
		<div class="aviso {aviso.tipo}" role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
			<strong>{aviso.texto}</strong>
			{#if aviso.campos?.length}
				<ul>
					{#each aviso.campos as c (c.campo)}
						<li><a href="#{c.campo === 'manchete' ? 'materias' : c.campo.replaceAll('.', '-')}">{c.mensagem}</a></li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}

	<div class="grade">
		<section id="materias" class="materias" aria-label="Matérias da edição" tabindex="-1">
			{#if edicao.materias.length === 0}
				<p class="vazio">Nenhuma matéria ainda. Adicione a primeira; ela vira a manchete.</p>
			{/if}
			{#each edicao.materias as m, i (m.id)}
				{@const n = i + 1}
				{@const ctx = `da matéria ${n}`}
				<fieldset class="materia" class:e-manchete={edicao.manchete_id === m.id} class:e-rumor={m.status === 'rumor'}>
					<legend>
						<span class="numero">Matéria {n}</span>
						{#if edicao.manchete_id === m.id}<span class="selo manchete">Manchete</span>{/if}
						{#if m.status === 'rumor'}<span class="selo rumor">Rumor</span>{/if}
					</legend>

					<div class="acoes">
						<label class="opcao manchete-opcao">
							<input type="radio" name="manchete" value={m.id} bind:group={edicao.manchete_id} aria-label="Manchete: matéria {n}" />
							Manchete<span class="sr"> — matéria {n}</span>
						</label>
						<span class="espaco"></span>
						<button type="button" id="{m.id}-cima" class="botao discreto" aria-label="Mover matéria {n} para cima" title="Mover para cima" disabled={i === 0} onclick={() => mover(i, -1)}>↑</button>
						<button type="button" id="{m.id}-baixo" class="botao discreto" aria-label="Mover matéria {n} para baixo" title="Mover para baixo" disabled={i === edicao.materias.length - 1} onclick={() => mover(i, 1)}>↓</button>
						<button type="button" class="botao discreto remover" aria-label="Remover matéria {n}" onclick={() => remover(i)}>Remover<span class="sr"> matéria {n}</span></button>
					</div>

					<Campo id="{m.id}-titulo" rotulo="Título" contexto={ctx} max={120} bind:valor={m.titulo} erro={errosCampo[`${m.id}.titulo`]} />
					<Campo id="{m.id}-chamada" rotulo="Chamada na voz do Red" contexto={ctx} max={180} bind:valor={m.chamada} dica="Frase curta, do jeito que o Red falaria no widget." erro={errosCampo[`${m.id}.chamada`]} />
					<Campo id="{m.id}-resumo" rotulo="Resumo" contexto={ctx} max={1200} tipo="area" bind:valor={m.resumo} erro={errosCampo[`${m.id}.resumo`]} />

					<div class="linha">
						<div>
							<label for="{m.id}-categoria">Categoria<span class="sr"> {ctx}</span></label>
							<select id="{m.id}-categoria" aria-label="Categoria {ctx}" bind:value={m.categoria}>
								{#each CATEGORIAS as c (c.valor)}<option value={c.valor}>{c.rotulo}</option>{/each}
							</select>
						</div>
						<fieldset class="apuracao" id="{m.id}-status" aria-label="Apuração {ctx}">
							<legend class="rotulo">Apuração<span class="sr"> {ctx}</span></legend>
							<label class="opcao">
								<input type="radio" name="status-{m.id}" value="confirmado" bind:group={m.status} aria-label="Confirmado: matéria {n}" />
								Confirmado<span class="sr"> — matéria {n}</span>
							</label>
							<label class="opcao opcao-rumor">
								<input type="radio" name="status-{m.id}" value="rumor" bind:group={m.status} aria-label="Rumor: matéria {n}" />
								Rumor<span class="sr"> — matéria {n}</span>
							</label>
						</fieldset>
					</div>

					<div class="linha">
						<Campo id="{m.id}-fonte-nome" rotulo="Fonte: nome" contexto={ctx} max={80} bind:valor={m.fonte.nome} erro={errosCampo[`${m.id}.fonte.nome`]} />
						<Campo id="{m.id}-fonte-url" rotulo="Fonte: link" contexto={ctx} max={2000} tipo="url" bind:valor={m.fonte.url} erro={errosCampo[`${m.id}.fonte.url`]} />
					</div>
				</fieldset>
			{/each}
			<button type="button" class="botao adicionar" onclick={adicionar} disabled={edicao.materias.length >= 12}>+ Adicionar matéria</button>
		</section>

		<aside class="lateral">
			<Widget materias={edicao.materias} mancheteId={edicao.manchete_id} />
		</aside>
	</div>
</div>

<style>
	.selos {
		display: flex;
		gap: 0.4rem;
	}
	.barra {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		background: color-mix(in srgb, var(--papel) 92%, transparent);
		backdrop-filter: blur(6px);
		padding: 0.7rem 0;
		margin-bottom: 1rem;
		border-bottom: 1px solid var(--regua);
	}
	.estado {
		margin: 0 auto 0 0;
		font: 0.85rem var(--mono);
		color: var(--apagado);
	}
	.aviso {
		margin-bottom: 1.25rem;
	}
	.grade {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 360px;
		gap: 2rem;
		align-items: start;
	}
	@media (max-width: 980px) {
		.grade {
			grid-template-columns: 1fr;
		}
	}
	.lateral {
		position: sticky;
		top: 4.5rem;
	}
	.materias {
		display: grid;
		gap: 1.25rem;
	}
	.materias:focus {
		outline: none;
	}
	.vazio {
		border: 2px dashed var(--regua);
		border-radius: 8px;
		padding: 2rem;
		text-align: center;
		color: var(--apagado);
		margin: 0;
	}
	.materia {
		margin: 0;
		background: var(--cartao);
		border: 1px solid var(--regua);
		border-radius: 8px;
		padding: 1rem 1.25rem 1.25rem;
		display: grid;
		gap: 0.9rem;
		min-width: 0;
	}
	.materia.e-manchete {
		border-color: var(--red);
		box-shadow: 0 10px 28px -20px rgb(194 38 28 / 0.7);
	}
	.materia.e-rumor {
		background-image: linear-gradient(90deg, rgb(255 183 3 / 0.09), transparent 40%);
	}
	legend {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0 0.4rem;
		margin-left: -0.4rem;
	}
	.numero {
		font: 700 1.05rem/1 var(--serif);
	}
	.acoes {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		margin-top: -0.4rem;
	}
	.espaco {
		flex: 1;
	}
	.opcao {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-weight: 600;
		font-size: 0.9rem;
		color: var(--tinta);
		margin: 0;
		cursor: pointer;
		padding: 0.35rem 0.6rem;
		border: 1.5px solid var(--regua);
		border-radius: 999px;
		background: #fff;
	}
	.opcao:has(input:checked) {
		border-color: var(--tinta);
	}
	.manchete-opcao:has(input:checked) {
		border-color: var(--red);
		color: var(--red-escuro);
	}
	.opcao-rumor:has(input:checked) {
		background: var(--rumor);
		border-color: #1b1300;
	}
	input[type='radio'] {
		accent-color: var(--tinta);
		margin: 0;
	}
	.remover {
		color: var(--red-escuro);
	}
	.linha {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 0.9rem;
		align-items: start;
	}
	.apuracao {
		border: 0;
		padding: 0;
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.apuracao legend {
		width: 100%;
		margin: 0 0 0.3rem;
		padding: 0;
	}
	.adicionar {
		justify-self: start;
		border-style: dashed;
	}
</style>
