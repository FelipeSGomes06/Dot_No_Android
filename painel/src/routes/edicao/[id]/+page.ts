import { api, type Edicao } from '#lib/api.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params, parent }) => {
	await parent(); // garante a sessão antes de pedir dados
	return { edicao: await api<Edicao>('GET', `/api/editor/edicoes/${params.id}`) };
};
