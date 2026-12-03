<script lang="ts">
	import { page } from '$app/state';
</script>

<div class="pagina">
	<div class="aviso erro" role="alert">
		<strong>Erro {page.status}.</strong>
		{page.error?.message}
		<p><a href="/">Voltar para as edições</a></p>
	</div>
</div>
