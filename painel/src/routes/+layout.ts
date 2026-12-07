import { redirect } from '@sveltejs/kit';
import { api, contaEscolhida, escolherConta, obterSessao, type Conta } from '#lib/api.ts';
import type { LayoutLoad } from './$types';

// SPA: tudo roda no navegador; o backend só entrega arquivos estáticos e a API.
export const ssr = false;

export const load: LayoutLoad = async ({ url, depends }) => {
	depends('red:contas');
	const sessao = await obterSessao();
	if (!sessao && url.pathname !== '/entrar') redirect(307, '/entrar');
	if (sessao && url.pathname === '/entrar') redirect(307, '/');
	if (sessao && !sessao.admin && url.pathname.startsWith('/contas')) redirect(307, '/');
	// o administrador escolhe a conta em que trabalha; o editor restrito só tem a dele
	const contas = sessao?.admin ? await api<Conta[]>('GET', '/api/editor/contas') : [];
	if (sessao?.admin && !contas.some((c) => c.id === contaEscolhida())) escolherConta('principal');
	return {
		usuario: sessao?.usuario ?? null,
		admin: sessao?.admin ?? false,
		contaNome: sessao?.conta_nome ?? null,
		contas,
		conta: sessao ? contaEscolhida() : 'principal'
	};
};
