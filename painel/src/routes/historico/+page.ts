import { api, naConta, type Revisao } from '#lib/api.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent }) => {
	await parent();
	return { revisoes: await api<Revisao[]>('GET', naConta('/api/editor/revisoes')) };
};
