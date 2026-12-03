<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { entrar } from '#lib/api.ts';

	let usuario = $state('');
	let senha = $state('');
	let erro = $state('');
	let enviando = $state(false);

	async function enviar(e: SubmitEvent) {
		e.preventDefault();
		erro = '';
		enviando = true;
		try {
			await entrar(usuario, senha);
			await invalidateAll();
			await goto('/');
		} catch (err) {
			erro = (err as Error).message;
		} finally {
			enviando = false;
		}
	}
</script>

<div class="entrar">
	<form onsubmit={enviar} aria-labelledby="titulo-entrar">
		<p class="sobretitulo">Acesso do editor</p>
		<h1 id="titulo-entrar">Entrar na redação</h1>
		<div>
			<label for="usuario">Usuário</label>
			<input id="usuario" name="usuario" type="text" autocomplete="username" required bind:value={usuario} />
		</div>
		<div>
			<label for="senha">Senha</label>
			<input id="senha" name="senha" type="password" autocomplete="current-password" required bind:value={senha} />
		</div>
		{#if erro}<p class="aviso erro" role="alert">{erro}</p>{/if}
		<button type="submit" class="botao primario" disabled={enviando}>Entrar</button>
	</form>
</div>

<style>
	.entrar {
		min-height: 70vh;
		display: grid;
		place-items: center;
		padding: 2rem 1rem;
	}
	form {
		width: min(400px, 100%);
		display: grid;
		gap: 1.1rem;
		background: var(--cartao);
		border: 1px solid var(--regua);
		border-top: 6px solid var(--red);
		border-radius: 8px;
		padding: 2rem;
		box-shadow: 0 10px 30px -18px rgb(27 23 19 / 0.45);
	}
	h1 {
		font-size: 1.9rem;
		margin-bottom: 0.3rem;
	}
	.sobretitulo {
		margin: 0;
	}
	button {
		justify-content: center;
		padding-block: 0.85em;
	}
</style>
