# Matriz e Procedimentos de Testes

A fonte canonica de evidencias de teste, ambiente medido e resultados reais observados encontra-se em [validation-matrix.md](../validation-matrix.md).

```powershell
# Suite completa atual (Node.js built-in test runner)
npm test
# ou sequencial estrito:
node --test --test-concurrency=1 tests

# Suites individuais
node --test tests/fase5_protocol_and_xml.test.js
node --test tests/wasm_cryengine.test.js
npm run test:graphics
npm run test:security
npm run test:rea
npm run test:webport
npm run test:botw
```

> [!IMPORTANT]
> Nenhuma funcionalidade deve ser reportada como `IMPLEMENTADO` sem execucao de teste real verificada na sessao corrente e registrada em [validation-matrix.md](../validation-matrix.md).
