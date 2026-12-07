<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { escolherConta, sair } from '#lib/api.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const links = $derived([
		{ href: '/', rotulo: 'Edições' },
		{ href: '/historico', rotulo: 'Histórico' },
		{ href: '/credenciais', rotulo: 'Credenciais' },
		...(data.admin ? [{ href: '/contas', rotulo: 'Contas' }] : [])
	]);

	async function trocarConta(e: Event) {
		escolherConta((e.currentTarget as HTMLSelectElement).value);
		// a edição aberta é de outra conta: volta para a lista da conta escolhida
		if (page.url.pathname.startsWith('/edicao/')) await goto('/');
		await invalidateAll();
	}
	const ativo = (href: string) =>
		href === '/' ? page.url.pathname === '/' || page.url.pathname.startsWith('/edicao/') : page.url.pathname.startsWith(href);

	async function encerrar() {
		await sair();
		await goto('/entrar');
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<a class="pular" href="#conteudo">Pular para o conteúdo</a>

<header class="cabecalho">
	<div class="faixa">
		<a class="marca" href="/" aria-label="Red · Redação, início">
			<span class="logo">Red</span><span class="ponto" aria-hidden="true"></span>
			<span class="secao">Redação</span>
		</a>
		{#if data.usuario}
			<nav aria-label="Seções do painel">
				{#each links as l (l.href)}
					<a href={l.href} aria-current={ativo(l.href) ? 'page' : undefined}>{l.rotulo}</a>
				{/each}
			</nav>
			<div class="conta">
				{#if data.admin}
					<label class="meta" for="conta-atual">Conta</label>
					<select id="conta-atual" value={data.conta} onchange={trocarConta}>
						{#each data.contas as c (c.id)}
							<option value={c.id}>{c.nome}</option>
						{/each}
					</select>
				{:else if data.contaNome}
					<span class="meta">Conta: <strong>{data.contaNome}</strong></span>
				{/if}
				<span class="meta">{data.usuario}</span>
				<button type="button" class="botao discreto" onclick={encerrar}>Sair</button>
			</div>
		{/if}
	</div>
</header>

<main id="conteudo" tabindex="-1">
	{@render children()}
</main>

<style>
	.pular {
		position: absolute;
		left: -999px;
		top: 0.5rem;
		background: var(--tinta);
		color: #fff;
		padding: 0.5rem 1rem;
		z-index: 10;
	}
	.pular:focus {
		left: 0.5rem;
	}
	.cabecalho {
		border-bottom: 4px double var(--tinta);
		background: var(--papel);
	}
	.faixa {
		max-width: 1280px;
		margin: 0 auto;
		padding: 0.9rem clamp(1rem, 3vw, 2.5rem);
		display: flex;
		align-items: center;
		gap: clamp(1rem, 3vw, 2.5rem);
		flex-wrap: wrap;
	}
	.marca {
		display: flex;
		align-items: baseline;
		gap: 0.15rem;
		text-decoration: none;
	}
	.logo {
		font: 800 2rem/1 var(--serif);
		letter-spacing: -0.03em;
	}
	.ponto {
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 50%;
		background: var(--red);
		margin-right: 0.6rem;
	}
	.secao {
		font: 700 0.72rem/1 var(--sans);
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--apagado);
	}
	nav {
		display: flex;
		gap: 0.25rem;
		flex: 1;
	}
	nav a {
		font-weight: 600;
		text-decoration: none;
		padding: 0.45rem 0.75rem;
		border-radius: 6px;
		color: var(--tinta-2);
	}
	nav a:hover {
		background: var(--papel-2);
	}
	nav a[aria-current='page'] {
		color: var(--tinta);
		box-shadow: inset 0 -3px 0 var(--red);
		border-radius: 0;
	}
	.conta {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	main:focus {
		outline: none;
	}
</style>
