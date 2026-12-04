# Business Analytics Studio ユーザーガイド

経営企画・業務改善担当者、役員・本部長など、初めてBASを使う方向けの操作ガイドです。各章に実際のサンプル画面と、画面内の主な項目の説明を掲載しています。章は前から順に読めます。前後リンクをたどるか、目的に合う章からご覧ください。

> **重要:** スクリーンショットは組み込みの架空サンプルを使った画面です。掲載数値や社名・人物名は説明用であり、実績や推奨値ではありません。実データを扱う場合は[第7章](07-real-data-pack.md)を先に読み、社内の利用承認を得てください。

## 章の目次

| 順 | ドキュメント | こんなとき読む |
|---|---|---|
| 1 | [Windowsのセットアップ・起動・終了](01-setup.md) | BASをPCに準備し、生成AI（GitHub Copilot／Microsoft Foundry）を選んで、起動・終了する |
| 2 | [画面の見方と最初の操作](02-orientation.md) | 画面上部・左側メニュー・メイン画面・成果物の見方を、番号つきの画面で把握する |
| 3 | [企業とProjectの管理](03-projects.md) | 実際の企業・取り組みを登録し、保存・復元する |
| 4 | [分析・KPI・OKR](04-analysis-kpi.md) | 分析を作り、KPIと目標を記録する |
| 5 | [議論・決定・次のアクション](05-discussion.md) | 会議の論点と合意事項を記録する |
| 6 | [データカタログの取り込みと突合](06-data-catalog.md) | CSV/JSONのデータ項目一覧を照合する |
| 7 | [実データとProjectパック](07-real-data-pack.md) | 概要・地図・業務フロー・最適化に実データを反映する。Copilot でProjectパックを作り、Work IQ で社内情報を加える |
| 8 | [会議での確認・出力・保管](08-meetings-and-backup.md) | 数値を読み、出力を確認し、バックアップする |
| 9 | [管理者向け：AzureとGitHub Copilotの準備・社内ユーザーの追加](09-admin-setup.md) | （管理者）Microsoft Foundry のリソースと権限を用意し、社内ユーザーを追加・削除する。GitHub Copilot のシートとポリシーを設定する |
| 10 | [他の組織・制限された PC で使う（管理者と利用者の分担）](10-other-organizations.md) | 別の組織や、インストールが禁止された PC で使う。Azure・Entra・IT・利用者のだれが何をするか、2人目以降の追加 |

## 目的別の読み方

- **初回利用:** [セットアップ](01-setup.md) → [画面の見方](02-orientation.md) → [Project](03-projects.md) → [分析・KPI](04-analysis-kpi.md) → [議論](05-discussion.md)。
- **実データを使う:** [画面の見方](02-orientation.md) → [データ利用の違い](06-data-catalog.md) → [Projectパック](07-real-data-pack.md) → [会議・保管](08-meetings-and-backup.md)。
- **会議資料を作る:** [分析・KPI](04-analysis-kpi.md) → [議論](05-discussion.md) → [会議・保管](08-meetings-and-backup.md)。
- **Work IQ（Microsoft 365 の社内情報）でProjectパックを作る:** [セットアップの「Work IQ を使う場合の準備」](01-setup.md#work-iq-を使う場合の準備任意) → [Foundry の接続](07-real-data-pack.md#foundry-の接続を設定する) → [Work IQ で社内情報を加える](07-real-data-pack.md#work-iq-で社内情報を加えるmicrosoft-foundry-のときだけ)。
- **管理者として社内に展開する:** [管理者向けの準備](09-admin-setup.md) → [社内ユーザーの追加](09-admin-setup.md#3-社内ユーザーを追加削除する) → 利用者に[セットアップ](01-setup.md)を案内。
- **他の組織・インストールできない PC に展開する:** [担当と全体の流れ](10-other-organizations.md#全体の流れだれが何をするか) → [管理者がすること](10-other-organizations.md#管理者がすること) → 利用者に[利用者がすること](10-other-organizations.md#利用者がすること)を案内 → [2人目以降の追加](10-other-organizations.md#2人目以降の利用者を追加する)。

## 画面図とスクリーンショット

![BASの利用開始から会議での活用まで](assets/getting-started.svg)

![Project入力、Projectパック、カタログ突合のデータ経路](assets/data-paths.svg)

実際の画面キャプチャは[スクリーンショット一覧](screenshots/README.md)に保存しています。撮影対象は画面ごとに対応する章にも掲載し、画像の丸い番号ごとに「ここでできること」を表で説明しています。撮影日・画面の大きさ・撮影条件と作り直し方はスクリーンショット一覧に記載しています。ニュースや生成時刻は閲覧時と一致しない場合があります。

## 前後のドキュメント

**前:** [リポジトリREADME（全体の入口・このガイドの目次）](../README.md)

**次:** [第1章 Windowsのセットアップ・起動・終了](01-setup.md)

開発者向けの機能・テスト・CLI一覧は[リポジトリREADME](../README.md)を参照してください。実データ利用の承認、社内ネットワーク公開、AIへの送信可否などは、組織の情報管理責任者の判断が優先されます。
