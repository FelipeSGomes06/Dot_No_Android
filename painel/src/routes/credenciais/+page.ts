import { api, naConta, type Credencial } from '#lib/api.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent }) => {
	await parent();
	return { credenciais: await api<Credencial[]>('GET', naConta('/api/editor/credenciais')) };
};
