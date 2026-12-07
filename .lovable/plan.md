# Entregas: ajustes da equipe de apoio, contatos, filtros e erros de conexão

## 1. Nome "Equipe de apoio"
- Trocar o texto "Colaborador(es)" por "Equipe de apoio" em todas as telas (menu, painel, usuários, perfil, chat, exportações). O tipo interno continua o mesmo, sem mexer nos dados.

## 2. Permissões da equipe de apoio nas entregas
- Ver os botões TODOS / ATIVOS / INATIVOS / MARCAR TODOS / DESMARCAR TODOS.
- Editar, excluir, ativar/desativar somente as entregas que ela mesma criou (admin continua podendo tudo). Botões escondidos nas entregas de outros, e bloqueio também no servidor.
- Novo filtro "Minhas entregas" com link próprio (ex.: `/entregas?criador=<id>`) para a pessoa compartilhar só as entregas dela.

## 3. Cadastro de entrega
- Cadastro em massa: colar vários blocos de texto de uma vez cria uma entrega por bloco, mostrando antes quantas serão criadas. Blocos repetidos dentro do mesmo colar viram entregas separadas; continua bloqueado cadastrar de novo uma entrega idêntica a uma já existente.
- Proibir entrega vazia: precisa ter ao menos um campo preenchido além do código.
- Duas opções de contato, ambas marcadas por padrão: "WhatsApp" e "Falar pelo sistema". Pode desmarcar uma, mas não as duas.

## 4. Página da entrega
- Mostrar só os botões de contato marcados no cadastro, igual para usuários, admin e equipe de apoio.
- Botão "Falar pelo sistema" em amarelo (em todos os lugares onde aparece).

## 5. Filtros da lista
- Estado e cidade (origem e destino) viram listas de seleção com somente os valores que têm entregas, com a quantidade ao lado: "PE (45)". Cidade segue o estado escolhido.
- Novos filtros: Tipo de veículo, Tipo de carroceria (mesmo formato com quantidade) e Data de lançamento (de/até).
- Ordenação: por lançamento (mais recente), por data, por estado.
- Ativas sempre antes das inativas na lista, para não ficarem misturadas.
- Todos os filtros ficam no link da página: ao enviar o link, quem abrir já vê os filtros aplicados.

## 6. Celular
- Título "origem → destino" do card quebra em linhas em vez de ser cortado.

## 7. Falha de conexão no login e cadastro
- Investigar primeiro: ler os registros de erro e testar login/cadastro repetidas vezes para achar a causa (tempo limite, sessão, servidor do banco). Depois corrigir e, se for instabilidade passageira, tentar de novo automaticamente antes de mostrar o erro.

## Fora deste plano (precisa de detalhes)
- Print do chat com etiquetas ("Não lidas", "Pessoas online"): parece pedir esses filtros no painel de conversas. Fica para uma etapa seguinte após confirmar.

## Detalhes técnicos
- Nova coluna em `entregas`: `contato_whatsapp boolean default true`, `contato_sistema boolean default true` (script em docs/sql, rodar no banco do site).
- `entregas-status.ts`: `canManageEntregaStatus` aceita equipe de apoio; nova `canEditEntrega(me, entrega)` (admin ou `created_by = me.id`), usada em saveEntrega/deleteEntrega/setEntregaActive e na tela.
- Parser: `parseEntregasBulk(text)` divide por linhas em branco/repetição do primeiro campo; schema exige ≥1 campo de conteúdo. Testes novos para divisão em massa, entrega vazia, permissão por criador.
- Filtros via `validateSearch` (zod) no route `/entregas`; contagens calculadas da lista carregada.
- Login: verificar `translate-error.ts`, `session.ts` e logs; retry com backoff em erros de rede.
