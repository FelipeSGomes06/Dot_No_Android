import type { PageLoad } from './$types';

// a lista de contas vem do layout (data.contas), que só a carrega para o administrador
export const load: PageLoad = async ({ parent }) => {
	await parent();
	return {};
};
