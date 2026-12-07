import { goto } from '$app/navigation';

export type Categoria = 'ia' | 'hardware' | 'f1';
export type Status = 'rumor' | 'confirmado';

export interface Materia {
	id: string;
	titulo: string;
	chamada: string;
	resumo: string;
	categoria: Categoria;
	status: Status;
	fonte: { nome: string; url: string };
}

export interface Edicao {
	id: string;
	conta: string;
	versao: number;
	manchete_id: string | null;
	materias: Materia[];
	atualizada_em: string;
	situacao: 'rascunho' | 'publicada' | 'alterada';
	revisao: number | null;
	publicada_em: string | null;
	no_ar: boolean;
}

export interface Revisao {
	id: number;
	etag: string;
	no_ar: boolean;
	edicao: { id: string; revisao: number; publicada_em: string; manchete_id: string; materias: Materia[] };
}

export interface Credencial {
	id: string;
	nome: string;
	conta: string;
	criada_em: string;
	ultimo_uso_em: string | null;
	revogada_em: string | null;
}

export interface Conta {
	/** "principal" ou cta_… */
	id: string;
	nome: string;
	criada_em: string | null;
	editores: string[];
	credenciais_ativas: number;
	publicacoes: number;
}

export interface Sessao {
	usuario: string;
	csrf: string;
	/** administrador: vê e publica em todas as contas */
	admin: boolean;
	/** conta do editor restrito (null para o administrador) */
	conta: string | null;
	conta_nome: string | null;
}

export interface CampoErro {
	campo: string;
	mensagem: string;
}

export class ErroApi extends Error {
	constructor(
		public status: number,
		public codigo: string,
		message: string,
		public campos: CampoErro[] = []
	) {
		super(message);
	}
}

export const CATEGORIAS: { valor: Categoria; rotulo: string }[] = [
	{ valor: 'ia', rotulo: 'IA' },
	{ valor: 'hardware', rotulo: 'Hardware' },
	{ valor: 'f1', rotulo: 'F1' }
];
export const rotuloCategoria = (c: string) => CATEGORIAS.find((x) => x.valor === c)?.rotulo ?? c;

let sessao: Sessao | null | undefined;

const CHAVE_CONTA = 'red_conta';

/** Conta em que o administrador está trabalhando (o editor restrito usa sempre a dele). */
export function contaEscolhida(): string {
	if (!sessao?.admin) return sessao?.conta ?? 'principal';
	return localStorage.getItem(CHAVE_CONTA) || 'principal';
}

export function escolherConta(id: string) {
	localStorage.setItem(CHAVE_CONTA, id);
}

/** Nome da conta em que a página está, para o sobretítulo (vazio se só existe a principal). */
export function nomeConta(d: { admin: boolean; contas: Conta[]; conta: string; contaNome: string | null }) {
	if (!d.admin) return d.contaNome ?? '';
	if (d.contas.length <= 1) return '';
	return d.contas.find((c) => c.id === d.conta)?.nome ?? '';
}

/** Acrescenta ?conta= para o administrador; o servidor já sabe a conta do editor restrito. */
export function naConta(caminho: string) {
	return sessao?.admin ? `${caminho}?conta=${encodeURIComponent(contaEscolhida())}` : caminho;
}

export async function api<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
	const headers: Record<string, string> = {};
	if (corpo !== undefined) headers['content-type'] = 'application/json';
	if (metodo !== 'GET' && sessao) headers['x-csrf-token'] = sessao.csrf;
	const r = await fetch(caminho, {
		method: metodo,
		headers,
		body: corpo === undefined ? undefined : JSON.stringify(corpo),
		credentials: 'same-origin'
	});
	if (r.status === 204) return undefined as T;
	const dados = await r.json().catch(() => ({}));
	if (!r.ok) {
		if (r.status === 401 && caminho !== '/api/editor/login') {
			sessao = null;
			goto('/entrar');
		}
		throw new ErroApi(r.status, dados.erro ?? 'desconhecido', dados.mensagem ?? `Erro ${r.status}`, dados.campos ?? []);
	}
	return dados as T;
}

/** Sessão atual (consultada uma vez por carregamento do painel). */
export async function obterSessao() {
	if (sessao === undefined) {
		try {
			sessao = await api<Sessao>('GET', '/api/editor/sessao');
		} catch {
			sessao = null;
		}
	}
	return sessao;
}

export async function entrar(usuario: string, senha: string) {
	sessao = await api<Sessao>('POST', '/api/editor/login', { usuario, senha });
}

export async function sair() {
	try {
		await api('POST', '/api/editor/logout');
	} finally {
		sessao = null;
	}
}

export function novoId(prefixo: string) {
	return prefixo + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
}

const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const dataLocal = (iso: string | null) => (iso ? fmt.format(new Date(iso)) : '—');
