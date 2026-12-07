<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { api, contaEscolhida, dataLocal, nomeConta } from '#lib/api.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let nome = $state('');
	let nova = $state<{ id: string; nome: string; token: string } | null>(null);
	let erro = $state('');
	let copiado = $state(false);

	async function criar(e: SubmitEvent) {
		e.preventDefault();
		erro = '';
		try {
			nova = await api('POST', '/api/editor/credenciais', { nome, conta: contaEscolhida() });
			nome = '';
			copiado = false;
			await invalidateAll();
		} catch (err) {
			erro = (err as Error).message;
		}
	}

	async function revogar(id: string, rotulo: string) {
		if (!confirm(`Revogar a credencial "${rotulo}"? O aparelho que a usa deixa de receber edições.`)) return;
		try {
			await api('POST', `/api/editor/credenciais/${id}/revogar`);
			if (nova?.id === id) nova = null;
			await invalidateAll();
		} catch (err) {
			erro = (err as Error).message;
		}
	}

	async function copiar() {
		if (!nova) return;
		await navigator.clipboard.writeText(nova.token);
		copiado = true;
	}
</script>

<div class="pagina">
	<header class="titulo-pagina">
		<div>
			<p class="sobretitulo">App Android{nomeConta(data) ? ` · conta ${nomeConta(data)}` : ''}</p>
			<h1>Credenciais de leitura</h1>
		</div>
	</header>

	<p class="intro">
		Cada aparelho recebe uma credencial própria, que só lê a edição publicada <strong>nesta conta</strong> em
		<code>/api/v1/edicao</code>. Ela não publica nem acessa este painel. Revogue a de um aparelho perdido sem afetar os
		outros.
	</p>

	<form class="nova" onsubmit={criar}>
		<div class="campo">
			<label for="nome-credencial">Nome do aparelho</label>
			<input id="nome-credencial" type="text" placeholder="Ex.: Pixel do Felipe" required maxlength="60" bind:value={nome} />
		</div>
		<button type="submit" class="botao primario">Criar credencial</button>
	</form>

	{#if erro}<p class="aviso erro" role="alert">{erro}</p>{/if}

	{#if nova}
		<div class="aviso sucesso token" role="status">
			<strong>Credencial "{nova.nome}" criada.</strong> Copie o token agora: ele não será mostrado de novo.
			<div class="copiar">
				<label class="sr" for="token-novo">Token da credencial {nova.nome}</label>
				<input id="token-novo" type="text" readonly value={nova.token} onfocus={(e) => e.currentTarget.select()} />
				<button type="button" class="botao" onclick={copiar}>{copiado ? 'Copiado' : 'Copiar token'}</button>
			</div>
		</div>
	{/if}

	<table>
		<caption class="sr">Credenciais de leitura</caption>
		<thead>
			<tr><th scope="col">Aparelho</th><th scope="col">ID</th><th scope="col">Criada</th><th scope="col">Último uso</th><th scope="col">Situação</th><th scope="col"><span class="sr">Ações</span></th></tr>
		</thead>
		<tbody>
			{#each data.credenciais as c (c.id)}
				<tr class:revogada={c.revogada_em}>
					<td>{c.nome}</td>
					<td class="meta">{c.id}</td>
					<td class="meta">{dataLocal(c.criada_em)}</td>
					<td class="meta">{dataLocal(c.ultimo_uso_em)}</td>
					<td>{#if c.revogada_em}Revogada {dataLocal(c.revogada_em)}{:else}Ativa{/if}</td>
					<td>
						{#if !c.revogada_em}
							<button type="button" class="botao perigo" aria-label="Revogar {c.nome}" onclick={() => revogar(c.id, c.nome)}>Revogar<span class="sr"> {c.nome}</span></button>
						{/if}
					</td>
				</tr>
			{:else}
				<tr><td colspan="6" class="meta">Nenhuma credencial criada.</td></tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.intro {
		max-width: 70ch;
		color: var(--tinta-2);
	}
	.nova {
		display: flex;
		align-items: end;
		gap: 0.75rem;
		margin: 1.5rem 0;
		max-width: 560px;
	}
	.nova .campo {
		flex: 1;
	}
	.token {
		margin-bottom: 1.5rem;
	}
	.copiar {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.6rem;
	}
	.copiar input {
		font-family: var(--mono);
		font-size: 0.85rem;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		background: var(--cartao);
		border: 1px solid var(--regua);
		border-radius: 8px;
	}
	th,
	td {
		text-align: left;
		padding: 0.7rem 0.9rem;
		border-bottom: 1px solid var(--regua);
	}
	th {
		font: 700 0.72rem/1 var(--sans);
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--apagado);
	}
	tr.revogada td {
		color: var(--apagado);
	}
</style>
