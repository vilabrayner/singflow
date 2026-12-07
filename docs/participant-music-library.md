# Biblioteca musical do participante

Incremento autorizado em 25/11/2026, após a validação da beta.4. Não altera a versão
nem publica o aplicativo automaticamente.

## Uso

- Na aba Catálogo, a estrela marca/desmarca favoritas da conta autenticada.
- As abas Favoritas e Mais cantadas reutilizam a lista, busca fixa, rolagem interna
  e paginação de dez itens do catálogo. A busca dessas duas abas consulta somente
  o banco do SingFlow; não consome Last.fm, Spotify, YouTube ou CifraClub.
- Mais cantadas considera apenas apresentações concluídas em participações
  vinculadas à conta. Ordena por quantidade, apresentação mais recente e título.
  Pedidos pendentes ou cancelados não aumentam essa contagem.
- Minha conta usa dock inferior Home, Músicas e Participações, com rolagem interna.
  Músicas oferece a biblioteca diretamente no card, sem precisar de uma sessão aberta. Nesse
  contexto não há botão de adicionar pedido. O histórico musical reúne sessões
  vinculadas, com busca por música, artista ou sessão.
- Quem participa sem cadastro continua com os pedidos e o histórico da sessão.
  As coleções pessoais convidam a entrar na conta, sem associar pessoas pelo nome.

## Tom pessoal

Configurar um pedido continua alterando somente aquele pedido. A opção
“Lembrar este tom para as próximas participações” precisa ser marcada
explicitamente e exige participação vinculada à conta.

A preferência é um deslocamento inteiro de -24 a +24 semitons por música.
Aplica-se a novos pedidos e à troca efetiva de música; não modifica outros pedidos
já existentes nem reaplica a preferência em reenvios idempotentes.

No histórico, “Lembrar este tom” pode usar o tom cantado registrado pelo músico
quando o original permite calcular o deslocamento. Sem tom cantado, usa o
deslocamento pedido. Se o cálculo não for confiável, não oferece uma conversão
automática. Tons enarmônicos são aceitos; mudança de modo maior/menor não é
tratada como transposição.

Se o tom original do catálogo mudar, a preferência fica sinalizada para revisão
e deixa de ser aplicada automaticamente até uma confirmação explícita. Remover
a preferência não altera o pedido atual. Não existe prioridade de fila por
favorita, histórico, conta ou tom: chegada e ordenação da fila são preservadas.

## Persistência e privacidade

V26 cria `participant_song_preferences`, vinculada à conta e à música canônica.
Favorita e preferência de tom compartilham versão para detectar alterações
concorrentes. O servidor obtém a identidade autenticada; não aceita uma conta
arbitrária enviada pelo navegador. Alterações exigem CSRF.

A unificação transfere favoritas e preferências à música definitiva antes de
excluir a obsoleta. Favoritas são combinadas; uma preferência explícita já
existente na música definitiva é preservada. Preferências são associações que
impedem exclusão isolada da música, inclusive registros desmarcados mantidos
para controle de versão. A política de exclusão de dados pessoais deve abranger
essa tabela junto do perfil e dos vínculos.

O frontend consulta estados em lotes de até vinte músicas e mantém o resultado
durante a página. Logout/troca de identidade limpa a biblioteca e descarta
respostas anteriores em trânsito. Não há polling nem consulta externa para
favoritas, histórico ou preferências.

## Validação

- Backend: `./mvnw -B verify`, com PostgreSQL temporário do Testcontainers.
- Cenários focados: `ParticipantAccountsIntegrationTests` e `ParticipantMusicLibraryTests`.
- Interface: `npx playwright test e2e/participant-library.spec.ts e2e/participant-accounts.spec.ts e2e/participant-catalog.spec.ts`.
- Regressão de publicação: `npm run test:release`; build: `npm run build`.
- Conferência manual: entrar com conta vinculada, favoritar, cantar/concluir,
  consultar a outra sessão no histórico e optar por salvar um tom. Repetir com
  outra conta para conferir o isolamento. Reiniciar o backend pela IDE aplica V26.


Validação local concluída em 25/11/2026: verify completo aprovado pelo responsável,
build de produção, 12 cenários de conta/biblioteca em desktop e celular e 26 testes
de configuração. A regressão crítica teve 40 aprovações e um timeout no teste de
edição pelo músico; esse cenário passou na repetição isolada, sem alteração de
produção. A conferência visual mediu a largura da busca, o preenchimento da
listagem e a navegação do dock. Permanecem os avisos de orçamento de bundle/CSS
e dependências CommonJS já existentes no build.
