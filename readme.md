# Fusion

Servidor pessoal de streaming para fontes autorizadas. Reúne fontes de provedores e da biblioteca pessoal em um add-on, com painel para gerenciar a lista e acompanhar a reprodução.

[Início rápido](#início-rápido) · [Painel](#painel) · [Diagnóstico](#diagnóstico) · [Desenvolvimento](#desenvolvimento) · [Publicação](#publicação)

## Início rápido

**Requisitos:** Linux, Node.js 24, npm e FFprobe no `PATH`.

1. Clone o projeto e prepare a instalação.

   ```sh
   git clone https://github.com/lucsdsm/fusion.git
   cd fusion
   npm ci --ignore-scripts --omit=optional
   npm rebuild node-datachannel
   npm run init
   npm test
   ```

2. Inicie o servidor.

   ```sh
   npm start
   ```

3. Abra o [painel local](http://127.0.0.1:3005/admin) com o usuário `admin` e a senha gerada em `data/admin.key`.

<details>
<summary>Configurar a porta, a URL pública e o add-on</summary>

Copie [`.env.example`](.env.example) para `.env` e ajuste as variáveis conforme o ambiente.

| Variável | Finalidade |
| --- | --- |
| `PUBLIC_BASE_URL` | Endereço que o player usa para acessar o Fusion |
| `PORT` | Porta local do servidor |
| `ADDON_ID` | Identificador do add-on |

O manifesto fica em `/addon/<chave>/manifest.json`. Use a chave de `data/addon.key` e uma URL acessível ao player. Em uma TV, `127.0.0.1` aponta para a própria TV.

A inicialização gera chaves aleatórias e preserva os arquivos existentes. Use uma instância por diretório de cache.

</details>

## Painel

| Quero… | Onde fazer |
| --- | --- |
| Cadastrar ou corrigir uma fonte | **Provedores → Adicionar** ou **Editar** |
| Escolher a prioridade dos provedores | **Subir** e **Descer** alteram a ordem salva e a sequência enviada ao player |
| Tirar um provedor da lista temporariamente | **Desativar** |
| Acompanhar uma tentativa de reprodução | **Diagnóstico de reprodução** |
| Começar uma análise com o histórico vazio | **Limpar diagnóstico** |

A lista de fontes BitTorrent mostra a contagem de seeders informada pelo provedor, quando disponível.

## Diagnóstico

<details>
<summary><strong>HTTP 503</strong> · A análise excedeu o tempo limite</summary>

O FFprobe tem 30 segundos para analisar o arquivo. Confira os intervalos pedidos, o tempo até o primeiro byte e o número de pares conectados. Se repetir a mesma fonte em até dois minutos após o timeout, o Fusion pode reaproveitar as peças que já recebeu.

</details>

<details>
<summary><strong>HTTP 415</strong> · O formato foi rejeitado</summary>

O painel informa o contêiner, os codecs e os motivos da rejeição. O Fusion entrega o arquivo diretamente, sem transcodificação. A capacidade de reproduzir o formato também depende do aplicativo e do dispositivo.

</details>

<details>
<summary><strong>HTTP 507</strong> · O vídeo não cabe no orçamento de cache</summary>

Compare **peças necessárias no cache** com **limite disponível**. O Fusion considera as peças que cobrem o vídeo escolhido, incluindo as compartilhadas com outros arquivos do pacote. O limite de cache é de 15 GiB, com uma reserva de 5 GiB de disco.

</details>

<details>
<summary><strong>HTTP 200 ou 206</strong> · A resposta de vídeo foi aberta</summary>

O servidor iniciou a resposta. Se o player ainda falhar, confira os próximos eventos para ver se houve erro de leitura ou interrupção na transmissão.

</details>

## Desenvolvimento

Atualize a cópia com `git pull --ff-only` antes de editar. Para preparar um commit, rode os testes e confira os arquivos selecionados.

```sh
npm test
git add src admin
git diff --cached
git commit -m "fix: descreve a alteração"
```

<details>
<summary>Dependências e configuração local</summary>

- Mudanças de dependências devem incluir `package.json` e `package-lock.json`.
- Chaves, provedores, biblioteca e cache ficam fora do Git. Guarde valores reais em `.env` ou na configuração privada do serviço.
- Mantenha URLs autenticadas e logs fora do repositório. O painel gerencia os provedores diretamente no ambiente em uso.

</details>

## Publicação

Depois de revisar o commit, execute `git push origin main`. O push dispara o workflow **Deploy do Fusion**, que você pode acompanhar no [GitHub Actions](https://github.com/lucsdsm/fusion/actions/workflows/deploy.yml).

<details>
<summary>O que o deploy faz e como reverter</summary>

O workflow usa um token OIDC de curta duração para solicitar o deploy na VM. O serviço instala as dependências com os scripts desabilitados, reconstrói `node-datachannel` e executa os testes em uma área isolada. Em seguida, troca a versão e verifica a saúde da API.

O deploy reinicia o serviço e interrompe sessões em andamento. Se a nova versão falhar ao iniciar, o serviço restaura a anterior. Para desfazer uma alteração já publicada, use `git revert` e envie o novo commit. A restauração da versão preserva os dados persistentes.

Quem pode alterar a `main` pode executar código com acesso aos dados da aplicação. O serviço de implantação e a configuração da produção ficam na VM.

</details>
