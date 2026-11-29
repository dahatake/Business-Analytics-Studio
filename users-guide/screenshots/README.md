# ユーザーガイド画面キャプチャ一覧

掲載画像は実際に起動したBASをPlaywright Chromiumで撮影したPNGです。Windows上で撮影し、架空の組み込みサンプルまたは説明専用の「サンプル商事」Projectのみを使用しました。顧客の実データ、認証情報、外部サービスの画面は含みません。

| 画像 | 内容 | 説明章 |
|---|---|---|
| [01-home.png](01-home.png) | ホームのクイックスタート | [第1章](../01-setup.md)、[第2章](../02-orientation.md) |
| [01-setup-launch-screen.png](01-setup-launch-screen.png) | 起動直後の「企業と Project を選ぶ」画面と設定ボタン（枠で強調） | [第1章](../01-setup.md) |
| [01-setup-ai-provider.png](01-setup-ai-provider.png) | AI 設定の接続先の選択 | [第1章](../01-setup.md) |
| [01-setup-ai-foundry-entra.png](01-setup-ai-foundry-entra.png) | Microsoft Foundry ＋ Microsoft Entra ID のサインイン（ボタンを枠で強調） | [第1章](../01-setup.md) |
| [01-setup-ai-copilot.png](01-setup-ai-copilot.png) | GitHub Copilot SDK のサインイン状態とモデルの確認（ボタンを枠で強調） | [第1章](../01-setup.md) |
| [03-company-project.png](03-company-project.png) | 説明用企業とProject | [第3章](../03-projects.md) |
| [04-analysis.png](04-analysis.png) | SWOTの入力・結果 | [第4章](../04-analysis-kpi.md) |
| [04-kpi.png](04-kpi.png) | KPIとOKRの一覧・入力 | [第4章](../04-analysis-kpi.md) |
| [05-discussion.png](05-discussion.png) | 論点と議論記録 | [第5章](../05-discussion.md) |
| [06-catalog.png](06-catalog.png) | データエンティティ・カタログ突合 | [第6章](../06-data-catalog.md) |
| [06-catalog-import.png](06-catalog-import.png) | CSV取込後の突合結果 | [第6章](../06-data-catalog.md) |
| [07-overview.png](07-overview.png) | エグゼクティブサマリー・KPI | [第2章](../02-orientation.md)、[第8章](../08-meetings-and-backup.md) |
| [08-optimization.png](08-optimization.png) | 最適化の前提と結果 | [第7章](../07-real-data-pack.md)、[第8章](../08-meetings-and-backup.md) |
| [09-export.png](09-export.png) | 議論エクスポートダイアログ | [第8章](../08-meetings-and-backup.md) |
| [10-unblock-zip.png](10-unblock-zip.png) | zip のプロパティの「許可する」（枠で強調） | [第10章](../10-other-organizations.md) |
| [10-check-report.png](10-check-report.png) | 事前チェック（`--check`）の結果 | [第10章](../10-other-organizations.md) |
| [10-started.png](10-started.png) | 起動したときのウィンドウ | [第10章](../10-other-organizations.md) |
| [10-shortcut.png](10-shortcut.png) | `node.exe` へのショートカットのリンク先（枠で強調） | [第10章](../10-other-organizations.md) |
| [10-ai-entra-signin.png](10-ai-entra-signin.png) | ポータブル版の AI 設定で Microsoft Entra ID のサインイン（ボタンを枠で強調） | [第10章](../10-other-organizations.md) |
| [10-ai-workiq-cli.png](10-ai-workiq-cli.png) | Work IQ の接続方法「この PC の Work IQ CLI」（枠で強調） | [第10章](../10-other-organizations.md) |
| [10-network-check.png](10-network-check.png) | ネットワークの確認の結果（枠で強調） | [第10章](../10-other-organizations.md) |

撮影日: 2026-11-09
表示言語: 日本語
デスクトップビューポート: 1600 × 1100 CSS px
注意: 時計、ライブフィード、生成時刻など動的な値はキャプチャの後に変化することがあります。実際のサンプル数値は出典のある実績データではありません。

`01-setup-*.png` の4枚は 2026-11-27 に、新しく準備した BAS フォルダー（作業データなし）を `run.cmd` で起動し、日本語UI・1280 × 800 CSS px で撮影しました。サインイン前の状態で、アカウントやテナントの情報は含みません。

`10-*.png` の7枚は 2026-11-29 に、`node scripts/guide-screenshots-locked-down.ts --zip <ポータブル zip> --workiq <workiq.exe>` で撮影しました。zip（`win-arm64`、Copilot 部品なし）を `C:\Users\Public\BAS-guide` にインターネットから来た印付きで置き、エクスプローラーのプロパティ画面、実際の `--check` と起動の出力、展開した BAS の AI 設定（日本語UI・1280 × 800 CSS px、サインイン前）を撮影しています。

**前:** [ユーザーガイド目次](../README.md)

**次:** [第1章 Windowsのセットアップ・起動・終了](../01-setup.md)
