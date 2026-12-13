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

## Publicação

A VM consulta a branch `main` a cada minuto. Após instalar dependências com scripts desabilitados e reconstruir apenas node-datachannel e executar os testes em uma área isolada, ela troca a versão e verifica a saúde da API. Uma falha de inicialização restaura a versão anterior. O deploy reinicia o serviço e interrompe sessões em andamento. Dados persistentes não são revertidos.

Faça push apenas de código revisado. Quem pode alterar a main pode executar código com acesso aos dados da aplicação. Para desfazer uma alteração publicada, use `git revert` e envie o novo commit. O serviço de implantação é administrado separadamente na VM.
