# Meu Rumo · Finanças

Sistema pessoal de finanças focado em **crescimento financeiro**: lançamentos, orçamento, investimentos,
reserva de emergência e metas — com **captura automática das notificações do banco** no Android.

- **Início:** patrimônio total e evolução em 12 meses, entradas x saídas, taxa de poupança, gastos por categoria, orçamento, reserva e metas.
- **Lançamentos:** entradas, saídas e transferências por mês, com busca e filtros.
- **Caixa de entrada:** notificações do banco capturadas no celular, já com valor, tipo e estabelecimento; confirme com um toque.
  O sistema aprende a categoria de cada estabelecimento e a conta de cada app.
- **Crescer:** investimentos (aportes, resgates, atualização de valor e rendimento), reserva de emergência
  (meta em meses de custo de vida) e metas com prazo e quanto guardar por mês.
- **Contas:** todas as suas contas do mês, classificadas em **fixas** (mesmo valor todo mês) ou **variáveis** (luz, água, mercado),
  com prioridade (essencial / importante / supérfluo), dia de vencimento e duração (todo mês, até uma data ou parcelado).
  Marcar como paga cria o lançamento; se a notificação do banco já virou lançamento, o app sugere o vínculo.
  A análise compara as fixas com a renda: acima de **40%** (ajustável) ela lista o que cortar, começando pelo supérfluo,
  mostra variáveis acima do previsto, parcelas que terminam em breve e uma leitura 50/30/20.
- **Cartão:** aba própria do cartão de crédito, com a fatura calculada pelo ciclo (dia de fechamento e vencimento),
  status (em aberto, fechada, paga, vencida), limite usado, botão **Pagar fatura** e a explicação do que é entrada,
  saída e transferência no cartão.
- **Sonhos** (em Crescer): produtos que você quer comprar, com link, preço e imagem (o app tenta ler título, preço e
  foto do link), ordenados por prioridade. Cada sonho pode virar uma meta com uma caixinha/investimento vinculado, e a
  fila mostra em que mês cada um fica ao alcance com o valor que você guarda por mês. "Comprei" lança a saída.
- **Compra parcelada no cartão:** ao lançar uma compra no cartão (manual ou pela Caixa), ligue "Compra parcelada?" e informe
  o nº de parcelas com o valor total. A 1ª parcela entra na fatura atual e as demais viram uma conta parcelada em Contas
  (uma por mês, com "parcela k/n"), que você marca como paga a cada fatura.
- **Cartão com dinheiro guardado:** regra opcional por cartão: só passa no cartão se o valor for separado na hora.
  Cada compra tem a marcação "guardado"; o que não foi guardado aparece em laranja no Cartão e no Início. Configurando
  "guardar de" e "guardar em" (ex.: Nubank → Poupança), marcar registra a transferência, e o pagamento da fatura já sugere
  sair da poupança.
- **Posso gastar?** (botão no Início e no Cartão): você informa quanto, para quê, o motivo, se é necessidade ou desejo e
  como vai pagar. O app monta o retrato do momento (saldos, contas não pagas, cartão, reserva, metas, orçamento) e responde
  **pode / com cuidado / melhor não**, com os números. Com uma chave da API da Anthropic (Ajustes › Perfil), a Claude
  escreve a análise e sugere alternativas; sem chave, valem só as regras.
- **Página da categoria** (toque numa categoria no Início): lançamentos do mês, gráfico de 12 meses com a linha do limite,
  média dos meses anteriores, projeção para o fim do mês, onde mais gasta, e o limite mensal editável ali mesmo. Passou do
  limite, o Início mostra "Limite estourado" com as categorias.
- **Entidades** (Ajustes › Entidades): uma para a família e uma para cada empresa, cada qual com contas, categorias,
  lançamentos, cartões, contas a pagar, metas, sonhos e configurações próprias. Entidade do tipo "empresa" já vem com
  categorias de negócio. O seletor fica no Início (celular) e na barra lateral (desktop). O token do celular pertence
  à entidade em que foi gerado, então dá para ter uma macro para os apps do banco pessoal e outra para o PJ.
- **Ajustes:** contas e cartões, categorias com limite mensal, tokens do celular, exportação CSV.
- Funciona como app no celular (PWA: "Adicionar à tela inicial"), com tema claro/escuro automático.

## Stack

| Parte | Tecnologia |
|---|---|
| Backend | Node 22 + Fastify + PostgreSQL (`postgres.js`), TypeScript |
| Frontend | React + Vite + Recharts, TypeScript |
| Deploy | Docker Compose (app + Postgres + backup diário), Caddy opcional para HTTPS |
| Captura | MacroDroid (Android) → webhook `POST /api/capture` |

Valores são guardados em **centavos** (inteiros), nunca em ponto flutuante.

## Subir na VPS

Pré-requisito: Docker e Docker Compose instalados, e um subdomínio apontando para o IP da VPS
(ex.: `financas.meurumodiario.com.br`, registro **A**).

```bash
git clone https://github.com/ygorlima12/financaspessoais.git
cd financaspessoais
cp .env.example .env
# edite o .env: DOMAIN, POSTGRES_PASSWORD (openssl rand -hex 24), JWT_SECRET (openssl rand -hex 32)
nano .env
```

Escolha **um** dos jeitos de expor com HTTPS:

**A) A VPS ainda não tem proxy nas portas 80/443** — use o Caddy incluso (certificado automático):

```bash
docker compose --profile caddy up -d --build
```

**B) A VPS já tem Nginx/Traefik/Caddy/Easypanel** (por exemplo, servindo outro sistema) — suba só o app:

```bash
docker compose up -d --build
```

e aponte seu proxy para `http://127.0.0.1:3010` (porta definida em `APP_PORT`). Exemplo Nginx:

```nginx
server {
    server_name financas.seudominio.com.br;
    location / {
        proxy_pass http://127.0.0.1:3010;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

(depois `certbot --nginx -d financas.seudominio.com.br`).

**C) A VPS já tem um Nginx rodando em container** (outro projeto ocupando 80/443): no `.env`, ative
`COMPOSE_FILE=docker-compose.yml:docker-compose.proxy.yml` e `PROXY_NETWORK=<rede do nginx>`.
O app entra na rede desse Nginx como `financas-app:3000`, com limite de memória. Use
`deploy/nginx-financas.conf.example` como bloco do Nginx (ele não derruba o Nginx se o app estiver parado).

Abra o domínio no navegador: a **primeira conta criada** é a sua. Depois disso o cadastro fica fechado
(`ALLOW_SIGNUP=false`). Para liberar outra pessoa, mude para `true`, `docker compose up -d`, crie a conta e volte para `false`.

As migrações do banco rodam sozinhas ao iniciar.

### Atualizar

```bash
git pull && docker compose up -d --build     # (+ --profile caddy se usar o Caddy)
```

### Backup

O serviço `backup` grava `backups/financas-AAAA-MM-DD.sql.gz` todo dia e mantém 30 dias.
Copie essa pasta para fora da VPS de vez em quando. Para restaurar:

```bash
gunzip -c backups/financas-2026-11-13.sql.gz | docker compose exec -T db psql -U financas financas
```

## Conectar o celular

Passo a passo em **[docs/android-macrodroid.md](docs/android-macrodroid.md)**. Resumo: gere um token em
*Ajustes › Celular*, crie no MacroDroid o gatilho *Notificação recebida* (apps dos bancos) com a ação
*Requisição HTTP POST* para `https://SEU_DOMINIO/api/capture`, cabeçalho `Authorization: Bearer SEU_TOKEN`.

## Como os números são calculados

- **"Já estava no saldo":** ao cadastrar o saldo inicial de uma conta pelo saldo atual do banco, tudo que já foi pago ou recebido
  antes está embutido nele. Lançamentos marcados com essa opção (no formulário, no "Pagar" de uma conta ou em "Já paguei este mês"
  ao criar a conta) entram no extrato e nas estatísticas do mês, mas não alteram o saldo.
- **Saldo da conta** = saldo inicial + entradas + resgates − saídas − aportes ± transferências.
- **Cartão de crédito** é uma conta que fica negativa conforme você gasta. Compra = saída com "sai de: Cartão";
  pagar a fatura = **transferência** da conta corrente para o cartão (assim a compra não conta duas vezes);
  entrada no cartão = estorno/crédito. A fatura que vence no mês M reúne as compras entre o fechamento anterior e o
  fechamento do ciclo; pagamentos feitos entre esse fechamento e o seguinte abatem dela.
- **Patrimônio** = soma de todas as contas + valor atual dos investimentos.
- **Investimento:** valor = aportes − resgates + rendimentos. "Atualizar valor" grava a diferença como rendimento.
  Aporte com conta de origem tira o dinheiro da conta (não conta como gasto).
- **Reserva de emergência:** soma das contas/investimentos marcados como reserva ÷ (custo mensal × meses).
  O custo mensal vem, por padrão, da soma das contas cadastradas vigentes no mês (fixas + estimativa das variáveis);
  em Investir › Reserva › Configurar dá para trocar pela média das despesas dos últimos 3 meses ou por um valor manual.
- **Metas:** valor guardado + saldo dos investimentos vinculados; com prazo, mostra quanto guardar por mês.
- **Sonhos (Crescer › Sonhos):** sonho (o porquê, papel da vida, horizonte, quando) → planos (metas com valor e prazo;
  investimentos e potes das divisões abastecem) → ações (únicas ou recorrentes, com responsável; as financeiras, com valor e
  plano, se marcam sozinhas quando o dinheiro entra no período). Estado do sonho muda sozinho (sonhando → planejando →
  em andamento). Revisão semanal: ações feitas, ritmo de guardar x necessário, próxima ação de cada sonho, humor e
  anotações, com resumo opcional pela IA. Início mostra os sonhos e as próximas ações; o sino avisa ações atrasadas e a
  revisão pendente (sáb/dom). A aba Metas virou os planos dentro dos sonhos; metas antigas aparecem para serem ligadas.
- **Divisões da entrada (Crescer › Divisões):** potes com percentual (dízimo, reserva, investimento, viagem, mesada…),
  configuráveis por entidade; cada entrada (manual ou por notificação) é repartida ao ser lançada. "Separar" executa o
  destino do pote: transferência para a reserva, aporte no investimento, valor guardado na meta, saída na categoria ou
  transferência para uma conta. Potes podem valer só para quem recebeu (ex.: "Ygor" só nas entradas do Ygor).
- **Importar extrato CSV (Extrato › ⬆ CSV):** envie o CSV do banco (qualquer um com colunas Data e Valor; Santander,
  Nubank, Inter…). O app compara com o que já está lançado na conta (mesmo valor, direção e data até 3 dias de distância,
  o que cobre notificações e lançamentos manuais), mostra o saldo do banco x saldo do app e lista só as linhas novas, com
  tipo sugerido (saída, entrada, foi para / veio de outra conta, ignorar) e categoria aprendida. Reimportar o mesmo arquivo
  não duplica nada.
- **Início › 🔔 Pendências:** notificações a revisar, contas atrasadas e próximas, limites estourados, cartão sem dinheiro
  guardado e divisões pendentes ficam atrás do sino (com contador), em vez de cards espalhados na tela.
- **Início › Cartão de crédito:** quanto está devendo no cartão, quanto vence este mês, fatia das saídas do mês e da renda
  (teto de referência: 30% da renda; verde até 20%, laranja até 30%, vermelho acima), variação de compras vs mês anterior.
- **Contas no cartão:** na lista de Contas, o que sai de um cartão aparece agrupado como uma única linha "Fatura · Cartão",
  com o total das contas, o dia de vencimento do cartão, o status da fatura e o total real da fatura; expande para ver
  cada conta. "Lançar na fatura" põe as contas pendentes na fatura; "Pagar fatura" abre o cartão no mês certo.
- **Cartão › guardar:** ao marcar "guardar" (ou "Guardar tudo") o app pergunta de qual conta o dinheiro sai e para qual
  poupança vai, registra a transferência (desconta da origem) e a classifica na categoria 💳 Cartão de crédito, que
  aparece em Início e em Categorias como "quanto saiu para o cartão" neste mês. A fatura mostra guardado x falta guardar.
- **Taxa de poupança** = (entradas − saídas) ÷ entradas do mês.
- **Contas fixas x renda:** soma das contas fixas vigentes no mês ÷ renda de referência (informada em Contas › Análise,
  ou a média das entradas dos últimos 3 meses). Cartão de crédito não é conta: cadastre as assinaturas e parcelas que vão nele.

## Desenvolvimento local

```bash
# Postgres local (ou: docker run -d -p 5432:5432 -e POSTGRES_USER=financas -e POSTGRES_PASSWORD=financas postgres:16-alpine)
npm run install:all
npm run dev:server     # API em http://localhost:3000 (usa postgres://financas:financas@localhost:5432/financas)
npm run dev:web        # app em http://localhost:5173 (proxy de /api para a 3000)
npm test               # testes do leitor de notificações
```

Estrutura:

```
server/
  migrations/        SQL do banco (aplicado automaticamente)
  src/parser/        leitor de notificações bancárias (+ testes) e fallback com IA
  src/routes/        API (auth, contas, categorias, lançamentos, captura, investimentos, metas/reserva/painel)
  src/lib/finance.ts cálculos de saldo, patrimônio, reserva e metas
web/src/
  pages/             Início, Lançamentos, Caixa de entrada, Crescer, Ajustes
  components/        formulário de lançamento e componentes de interface
docs/                guia do MacroDroid
```

## Próximos passos possíveis

- Open Finance (Pluggy/Belvo) para conciliar com o extrato oficial.
- App Android próprio (NotificationListenerService) no lugar do MacroDroid.
- Lançamentos recorrentes e previsão de fluxo de caixa.
