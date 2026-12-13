# Fusion

Servidor pessoal de streaming para fontes autorizadas. Node.js 24, npm e FFprobe no PATH (Linux).

## Desenvolvimento local

```sh
npm ci --ignore-scripts --omit=optional
npm rebuild node-datachannel
npm run init
npm test
npm start
```

Abra http://127.0.0.1:3005/admin com o usuário `admin` e a senha de `data/admin.key`. A inicialização cria chaves aleatórias e preserva arquivos existentes. Para mudar a URL pública, a porta ou o identificador do add-on, copie `.env.example` para `.env`. Use apenas uma instância por diretório de cache.

As chaves, os provedores, a biblioteca e o cache ficam fora do Git. Não publique URLs autenticadas, arquivos de configuração locais nem logs. O painel gerencia provedores diretamente no ambiente em uso.

## Trabalhar no PC

```sh
git clone https://github.com/lucsdsm/fusion.git
cd fusion
```

Execute a instalação local acima. Antes de editar, atualize a cópia com `git pull --ff-only`. Para publicar, selecione os arquivos alterados e confira o conteúdo antes de enviar.

```sh
npm test
git add src admin
git diff --cached
git commit -m "Atualiza o Fusion"
git push origin main
```

Alterações de dependências devem incluir `package.json` e `package-lock.json`. O arquivo `.env.example` contém somente exemplos. Guarde os valores reais em `.env` ou na configuração privada do serviço.

## Publicação

Um push na branch `main` dispara o workflow **Deploy do Fusion** no GitHub Actions. O workflow usa um token OIDC de curta duração para solicitar a implantação na VM e acompanha o resultado pela aba Actions. Após instalar dependências com scripts desabilitados e reconstruir apenas node-datachannel e executar os testes em uma área isolada, ela troca a versão e verifica a saúde da API. Uma falha de inicialização restaura a versão anterior. O deploy reinicia o serviço e interrompe sessões em andamento. Dados persistentes não são revertidos.

Faça push apenas de código revisado. Quem pode alterar a main pode executar código com acesso aos dados da aplicação. Para desfazer uma alteração publicada, use `git revert` e envie o novo commit. O serviço de implantação e a configuração da produção ficam na VM.
