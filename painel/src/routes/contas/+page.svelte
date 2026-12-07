<script lang="ts">
	import { goto, invalidate } from '$app/navigation';
	import { api, dataLocal, escolherConta } from '#lib/api.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const MEMORIA = 10;
	let nome = $state('');
	let erro = $state('');
	let usuarios = $state<Record<string, string>>({});
	let senha = $state<{ conta: string; usuario: string; senha: string } | null>(null);
	let copiado = $state(false);

	async function criar(e: SubmitEvent) {
		e.preventDefault();
		erro = '';
		try {
			await api('POST', '/api/editor/contas', { nome });
			nome = '';
			await invalidate('red:contas');
		} catch (err) {
			erro = (err as Error).message;
		}
	}

	async function definirEditor(e: SubmitEvent, conta: string, rotulo: string) {
		e.preventDefault();
		erro = '';
		const usuario = (usuarios[conta] ?? '').trim();
		const existente = data.contas.find((c) => c.id === conta)?.editores.includes(usuario);
		if (existente && !confirm(`Gerar senha nova para "${usuario}" (${rotulo})? A senha antiga para de funcionar e as sessões abertas são encerradas.`)) return;
		try {
			const r = await api<{ usuario: string; senha: string }>('POST', `/api/editor/contas/${conta}/editores`, { usuario });
			senha = { conta: rotulo, usuario: r.usuario, senha: r.senha };
			copiado = false;
			usuarios[conta] = '';
			await invalidate('red:contas');
		} catch (err) {
			erro = (err as Error).message;
		}
	}

	async function trabalharEm(conta: string, destino: string) {
		escolherConta(conta);
		await goto(destino, { invalidateAll: true });
	}

	async function copiar() {
		if (!senha) return;
		await navigator.clipboard.writeText(senha.senha);
		copiado = true;
	}
</script>

<div class="pagina">
	<header class="titulo-pagina">
		<div>
			<p class="sobretitulo">Administração</p>
			<h1>Contas</h1>
		</div>
	</header>

	<p class="intro">
		Cada conta é de um leitor (por exemplo, um amigo) e tem as próprias edições, credenciais de leitura e editores. O
		editor de uma conta, que pode ser o Dot dele, só vê e publica nela. Você vê todas. O celular com uma credencial da
		conta lê só o que foi publicado nela. Cada conta guarda as últimas {MEMORIA} publicações; as mais antigas são
		apagadas sozinhas.
	</p>

	<form class="nova" onsubmit={criar}>
		<div class="campo">
			<label for="nome-conta">Nome da conta</label>
			<input id="nome-conta" type="text" placeholder="Ex.: João" required maxlength="60" bind:value={nome} />
		</div>
		<button type="submit" class="botao primario">Criar conta</button>
	</form>

	{#if erro}<p class="aviso erro" role="alert">{erro}</p>{/if}

	{#if senha}
		<div class="aviso sucesso token" role="status">
			<strong>Editor "{senha.usuario}" da conta {senha.conta} pronto.</strong> Copie a senha agora: ela não será mostrada
			de novo. Entregue usuário e senha a quem vai publicar nessa conta.
			<div class="copiar">
				<label class="sr" for="senha-nova">Senha do editor {senha.usuario}</label>
				<input id="senha-nova" type="text" readonly value={senha.senha} onfocus={(e) => e.currentTarget.select()} />
				<button type="button" class="botao" onclick={copiar}>{copiado ? 'Copiado' : 'Copiar senha'}</button>
			</div>
		</div>
	{/if}

	<ol class="lista">
		{#each data.contas as c (c.id)}
			<li class:atual={c.id === data.conta}>
				<div class="info">
					<h2>{c.nome}</h2>
					<p class="meta">
						{c.id === 'principal' ? 'Sua conta' : c.id}
						{#if c.criada_em}· criada {dataLocal(c.criada_em)}{/if}
						· {c.publicacoes} de {MEMORIA} publicações guardadas · {c.credenciais_ativas}
						{c.credenciais_ativas === 1 ? 'credencial ativa' : 'credenciais ativas'}
					</p>
					<p class="meta">
						Editores:
						{#if c.id === 'principal'}administradores ({c.editores.join(', ') || 'nenhum'}), que veem todas as contas
						{:else}{c.editores.join(', ') || 'nenhum ainda'}{/if}
					</p>
				</div>
				<div class="acoes">
					<button type="button" class="botao" aria-label="Edições da conta {c.nome}" onclick={() => trabalharEm(c.id, '/')}>Edições</button>
					<button type="button" class="botao" aria-label="Credenciais da conta {c.nome}" onclick={() => trabalharEm(c.id, '/credenciais')}>Credenciais</button>
				</div>
				{#if c.id !== 'principal'}
					<form class="editor" onsubmit={(e) => definirEditor(e, c.id, c.nome)}>
						<div class="campo">
							<label for="usuario-{c.id}">Usuário do editor da conta {c.nome}</label>
							<input
								id="usuario-{c.id}"
								type="text"
								placeholder="ex.: dot-{c.nome.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '') || 'amigo'}"
								required
								maxlength="40"
								pattern="[a-z0-9._\-]+"
								title="Letras minúsculas, números, ponto, hífen e sublinhado"
								bind:value={usuarios[c.id]}
							/>
						</div>
						<button type="submit" class="botao">Criar login ou trocar senha</button>
					</form>
				{/if}
			</li>
		{/each}
	</ol>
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
	.nova .campo,
	.editor .campo {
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
	.lista {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem;
		background: var(--cartao);
		border: 1px solid var(--regua);
		border-radius: 8px;
		padding: 1rem 1.25rem;
	}
	li.atual {
		border-color: var(--red);
	}
	.info {
		flex: 1;
		min-width: 16rem;
		display: grid;
		gap: 0.35rem;
	}
	.info p {
		margin: 0;
	}
	h2 {
		font-size: 1.35rem;
	}
	.acoes {
		display: flex;
		gap: 0.5rem;
	}
	.editor {
		flex-basis: 100%;
		display: flex;
		align-items: end;
		gap: 0.75rem;
		max-width: 560px;
	}
</style>
