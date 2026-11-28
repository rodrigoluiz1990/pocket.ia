# Pocket.ia

## Padrão visual dos combobox

Todo combobox do site usa o dropdown com checkboxes (`.multi-dd`), o mesmo da tela inicial. Qualquer filtro ou tela nova segue este padrão; não criar estilos próprios por combo.

Cada opção (`.multi-dd-item`) tem esta estrutura, nesta ordem:

```html
<label class="multi-dd-item" title="Texto completo">
  <input type="checkbox" />
  <span class="dd-icon-col">…ícone ou sigla…</span> <!-- opcional -->
  <span>Texto da opção</span>
</label>
```

As medidas ficam nos tokens de `:root` em `styles.css`. Mude o token, nunca um combo isolado:

| Token | Valor | Uso |
|---|---|---|
| `--dd-item-gap` | 6px | espaço entre checkbox, ícone e texto |
| `--dd-item-padding` | 4px 6px | espaço interno da opção |
| `--dd-check-size` | 15px | checkbox, tamanho fixo (não encolhe) |
| `--dd-icon-col` | 32px | coluna de ícone ou sigla, largura fixa |

Regras:
- **Checkbox mantém o visual original** (cor, sombra e margem herdadas); só o tamanho é travado com `flex: 0 0 var(--dd-check-size)`. Não trocar `accent-color`, sombra ou borda dele.
- **Checkbox e coluna de ícone/sigla têm tamanho fixo.** O texto é o único elemento que encolhe: corta com reticências e o texto completo vai no `title` da opção.
- **Combos com ícone ou sigla** envolvem o conteúdo em `.dd-icon-col`, para o texto começar no mesmo ponto em todos os combos. O ícone precisa caber em 32px (ex.: ícones de raridade com 10px de altura, recompensa até 22×18px).
- **Combos de escolha única** (`.single-dd`, ex.: Ordenar, Habilidade) seguem o mesmo padrão: `.single-dd-item` usa `--dd-item-padding`, peso normal, texto com reticências e `title` com o texto completo. Só não têm checkbox nem coluna de ícone.
- **Combos de expansão começam pela sigla** na coluna `.dd-icon-col` (classe `expansion-code`), seguida do nome sem a sigla entre parênteses. Em `app.js`, basta a `<option>` ter `data-code` (use `expansionDisplayCode`: "B4A" → "B4a", "PROMO-A" → "P-A"); opções sem sigla ficam com a coluna vazia para manter o alinhamento.
- **Ícones de raridade** vêm de `PocketiaWorkspace.rarityIconsHtml` (`workspace.js`), compartilhado entre as telas.
- Em `missoes.js`, use `bindMultiSelect(select, { iconsFor })`; em `app.js`, `bindCustomMultiSelects`.
