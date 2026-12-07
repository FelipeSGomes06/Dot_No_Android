import { api, naConta, type Edicao } from '#lib/api.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent }) => {
	await parent();
	return { edicoes: await api<Edicao[]>('GET', naConta('/api/editor/edicoes')) };
};
