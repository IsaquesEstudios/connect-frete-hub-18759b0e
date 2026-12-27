# Entregas
- [x] Impedir duplicidade quando todos os dados do frete forem iguais, ignorando o código gerado.
- [x] Substituir exclusão após dois dias por inativação, preservando o histórico para o administrador.
- [ ] Aplicar a proteção de duplicidade e a inativação agendada no banco externo (execução do SQL pendente).
- [x] Ajustar os cinco botões à ordem, cores e disposição horizontal da imagem enviada.
- [x] Adicionar filtros Todos, Ativos e Inativos para o administrador.
- [x] Adicionar seleção individual, Marcar todos e Desmarcar todos.
- [x] Permitir ao administrador desativar e reativar uma entrega (código e testes prontos).
- [ ] Aplicar a coluna de situação no banco externo (consulta confirmou que active ainda não existe; incluída em entregas-regras.sql).
- [ ] Conferir desativação e leitura pela tela com uma conta de administrador (sem sessão disponível).
## Ajustes de entregas (dez/2026)
- [x] "Equipe de apoio", permissões por criador, cadastro em massa, contatos, filtros com quantidade e no link, ordenação, celular, nova tentativa de login
- [ ] Usuário roda docs/sql/entregas-lote-contato.sql no banco do site e publica no Coolify
- [ ] Filtros de chat "Não lidas" / "Pessoas online" (aguardando confirmação)
## Permissões e conversas (dez/2026)
- [x] Regras de quem pode criar, editar e excluir contas conferidas no servidor (`src/lib/auth/permissions.ts`)
- [x] Mensagens enviadas em nome de quem está logado; exclusão de conversa apaga o histórico inteiro
- [ ] Publicar no Coolify e depois rodar docs/sql/00-tudo-em-ordem.sql no banco do site (substitui todos os outros scripts, inclusive os pendentes acima)
## Contato nas entregas (dez/2026)
- [x] Admin escolhe em Configurações quais botões motorista, empresa e equipe de apoio veem (`src/lib/entregas-contato.ts`)
- [x] Equipe de apoio conversa sobre a carga com o responsável pelo "Falar pelo sistema"
- [x] SQL do site reunido em docs/sql/00-tudo-em-ordem.sql
