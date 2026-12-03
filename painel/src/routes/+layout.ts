import { redirect } from '@sveltejs/kit';
import { obterSessao } from '#lib/api.ts';
import type { LayoutLoad } from './$types';

// SPA: tudo roda no navegador; o backend só entrega arquivos estáticos e a API.
export const ssr = false;

export const load: LayoutLoad = async ({ url }) => {
	const sessao = await obterSessao();
	if (!sessao && url.pathname !== '/entrar') redirect(307, '/entrar');
	if (sessao && url.pathname === '/entrar') redirect(307, '/');
	return { usuario: sessao?.usuario ?? null };
};
