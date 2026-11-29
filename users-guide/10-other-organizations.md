# 第10章 他の組織・制限された PC で使う（管理者と利用者の分担）

この章は、BAS を**自分たちの組織とは別の組織**（顧客・グループ会社など）や、**ソフトウェアのインストールが禁止された PC**で使うための手順です。だれが・どこで・何をして・何を見れば完了かを、すべての手順で分けて書いています。

前提は次のとおりです。

- 利用者の PC にはアプリをインストールできない。EXE（実行ファイル）は起動できる
- 組織は Microsoft 365 Copilot と Microsoft Azure を使える
- Azure 上の Work IQ（Microsoft Foundry 経由の Work IQ 接続）は使えない。Work IQ は利用者の PC で Microsoft の Work IQ CLI を使う

この構成では、BAS は**ポータブル版**（Node.js 同梱の zip。インストール不要）で動かし、生成AIはその組織の **Microsoft Foundry** を利用者本人の **Microsoft Entra ID** で呼び出し、社内情報は **Work IQ CLI** で取得します。生成AIの費用とデータは、すべてその組織のテナントとサブスクリプションの中に収まります。

**前:** [第9章 管理者向け：AzureとGitHub Copilotの準備・社内ユーザーの追加](09-admin-setup.md)

**目次:** [ユーザーガイド目次](README.md)

## 担当の名前

この章では、作業する人を次の4つに分けます。小さな組織では1人が複数を兼ねてもかまいません。

| 担当 | 主な権限 | この章でする作業 |
|---|---|---|
| **Azure 管理者** | サブスクリプションの共同作成者または所有者、役割を割り当てる権限 | Foundry リソース・モデル・役割の割り当て、費用とクォータ |
| **Entra／M365 管理者** | グループ管理者、ライセンス管理者、アプリケーション管理者（またはグローバル管理者） | 利用者グループ、Microsoft 365 Copilot のライセンス、Work IQ CLI への管理者の同意、条件付きアクセス |
| **端末・配布担当（IT）** | PC の管理（Intune・グループ ポリシーなど）、ファイル配布 | zip の入手と検証、Work IQ CLI の配置、実行の許可（AppLocker／WDAC）、プロキシ・通信の許可 |
| **利用者** | なし（一般ユーザー） | 展開・起動・事前チェック・AI 設定・サインイン |

## 全体の流れ（だれが何をするか）

| 段階 | # | だれが | 何をする | どこで | 完了の目安 |
|---|---|---|---|---|---|
| 準備（組織で1回） | A1 | Azure 管理者 | Foundry リソースとモデルのデプロイを作る | Azure | デプロイ名が決まる |
| | A2 | Entra／M365 管理者 | 利用者のセキュリティグループを作る | Entra 管理センター | グループのオブジェクト ID がある |
| | A3 | Azure 管理者 | Foundry リソースに、グループへ「Cognitive Services OpenAI User」を割り当てる | Azure（リソースの IAM） | IAM にグループと役割が表示される |
| | A4 | Entra／M365 管理者 | 利用者に Microsoft 365 Copilot のライセンスを割り当てる（Work IQ を使う場合） | Microsoft 365 管理センター | ライセンス欄に Microsoft 365 Copilot |
| | A5 | Entra／M365 管理者 | Work IQ CLI に組織の管理者の同意を与える（Work IQ を使う場合） | Entra 管理センター | エンタープライズ アプリ「Work IQ CLI」に同意済み |
| | A6 | Entra／M365 管理者 | 条件付きアクセスがサインインを止めないか確認する | Entra 管理センター | 試験利用者がサインインできる |
| | A7 | IT | zip を入手して検証し、Work IQ CLI を同梱し、実行を許可する | 管理用 PC・配布基盤 | 標準 PC で事前チェックが「起動できます」 |
| | A8 | IT | 通信先をプロキシ・ファイアウォールで許可する | ネットワーク機器 | 事前チェックの「接続」がすべて OK |
| | A9 | 管理者 → 利用者 | 「利用者に伝えること」を配る | メールなど | 利用者が受け取る |
| 利用開始（利用者ごと） | U1 | 利用者 | zip のブロックを解除して展開する | 自分の PC | フォルダーができる |
| | U2 | 利用者 | 事前チェックを実行する | 自分の PC | 「起動できます」 |
| | U3 | 利用者 | 起動する | 自分の PC | ブラウザーに BAS が開く |
| | U4 | 利用者 | AI 設定で Foundry に Entra ID でサインインし、接続をテストして保存する | BAS | 「接続確認済み・保存済み」 |
| | U5 | 利用者 | Work IQ CLI を選び、EULA に同意して検証する（使う場合） | BAS | Work IQ の検証が OK |
| 2人目以降 | M1 | Entra／M365 管理者 | グループに追加し、ライセンスを割り当てる | Entra／M365 管理センター | メンバー一覧に表示 |
| | M2 | 利用者 | U1〜U5 を行う | 自分の PC | 同上 |
| やめる人 | R1 | Entra／M365 管理者 | グループから外し、必要ならライセンスを外す | Entra／M365 管理センター | メンバー一覧から消える |

**2人目以降の利用者を追加するとき、Azure の役割や Foundry リソースは変更しません。** 役割は「グループ」に付けているので、グループに入れるだけで使えるようになります。

## 他の組織で必要になるもの

BAS は、使う組織のテナントにあるリソースだけを使います。BAS の作成者や別の組織のリソースは使いません。そのため、組織ごとに次を用意します。

| 必要なもの | 用意する担当 | 理由 |
|---|---|---|
| Azure サブスクリプション（従量課金） | Azure 管理者 | Foundry のモデル呼び出しが、その組織のサブスクリプションに課金される |
| Microsoft Foundry リソース（種類 AIServices、独自サブドメイン付き）とモデルのデプロイ | Azure 管理者 | BAS は Entra ID で接続するとき、独自サブドメインのエンドポイント（`https://<名前>.openai.azure.com`）を使う |
| モデルのクォータ（そのリージョン） | Azure 管理者 | クォータがないとデプロイを作れない |
| 利用者の Microsoft Entra ID アカウント（同じテナント） | Entra／M365 管理者 | 利用者本人の権限で呼び出す。社外の人はゲストとして招待する |
| 利用者のセキュリティグループ | Entra／M365 管理者 | 役割をグループに付け、追加・削除をメンバーの増減だけにする |
| Microsoft 365 Copilot のライセンス（Work IQ を使う人だけ） | Entra／M365 管理者 | Work IQ は Microsoft 365 Copilot の仕組みで社内情報を探す |
| Work IQ CLI への管理者の同意（Work IQ を使う場合、テナントで1回） | Entra／M365 管理者 | Work IQ CLI は、テナントの管理者の同意が必要な Microsoft Graph の権限を使う |
| BAS のポータブル zip（PC の種類に合わせる） | IT | インストール不要で起動するため |
| Work IQ CLI の実行ファイル `workiq.exe`（Work IQ を使う場合） | IT | npm に接続できない・署名済みのプログラムだけ許可する PC でも Work IQ を使うため |

BAS 専用のアプリの登録は不要です。BAS は、Foundry へのサインインに Azure CLI と同じ Microsoft の公開クライアント（アプリ ID `04b07795-8ddb-461a-bbee-02f9e1bf7b46`）を、Work IQ には Microsoft の Work IQ CLI 自身のサインインを使います。

## 管理者がすること

### A1〜A3. Foundry リソース・グループ・役割（Azure 管理者／Entra／M365 管理者）

手順は[第9章](09-admin-setup.md)のとおりです。管理用 PC（インストールが許されている PC）で `setup.ps1 -AzureAdmin` を実行すると、リソースグループ・Foundry リソース・モデルのデプロイ・グループ・役割の割り当てを一度に作ります。スクリプトを使えない組織は、[第9章「4. スクリプトを使わない場合（Azure ポータル）」](09-admin-setup.md#4-スクリプトを使わない場合azure-ポータル)の順に行います。

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1 -AzureAdmin -ResourceGroup rg-bas -AccountName bas-<組織名> -Location japaneast -DisableKeys -DryRun
```

`-DryRun` で作られる内容を確かめてから、`-DryRun` を外して実行します。作業を分担する場合に、それぞれに必要な権限は次のとおりです。

| 作業 | 担当 | 必要な役割（いずれか） | 対象 |
|---|---|---|---|
| リソースグループの作成 | Azure 管理者 | 共同作成者、所有者 | サブスクリプション |
| Foundry リソース・デプロイの作成、API キーの無効化 | Azure 管理者 | Cognitive Services 共同作成者、共同作成者、所有者 | リソースグループ |
| 役割の割り当て（A3） | Azure 管理者 | 所有者、ユーザー アクセス管理者、ロールベースのアクセス制御管理者 | Foundry リソース |
| セキュリティグループの作成（A2） | Entra／M365 管理者 | グループ管理者（一般ユーザーにグループ作成が許されていない場合） | Microsoft Entra ID |
| メンバーの追加・削除（M1・R1） | Entra／M365 管理者 またはグループの所有者 | グループの所有者、グループ管理者、ユーザー管理者 | そのグループ |

**利用者に付ける役割:**

| 役割 | 必須か | 付ける対象 | BAS でできること |
|---|---|---|---|
| Cognitive Services OpenAI User | **必須** | Foundry リソース（グループに） | チャット（Projectパック作成・ドラフトなど）。リソースとデプロイの一覧の表示もこの役割に含まれるので、閲覧者（Reader）は不要 |
| Cognitive Services Speech User | 任意 | 同上 | 音声（Speech） |
| Cognitive Services User | 任意 | 同上 | 画像（Vision） |
| Foundry User（旧称 Azure AI User） | 任意 | 同上 | Decision |

`setup.ps1 -AzureAdmin -ExtraRoles Speech,Vision,Decision` で任意の役割もまとめて割り当てられます。「所有者」「共同作成者」はリソースを管理する役割で、モデルを呼び出す権限（データ アクション）を含みません。管理者自身が BAS を使う場合も、グループに入ってください（[Microsoft Foundry のロールベースのアクセス制御（Microsoft Learn）](https://learn.microsoft.com/azure/foundry/concepts/rbac-foundry)）。

**確認（Azure 管理者）:** Azure ポータルで Foundry リソースの **アクセス制御 (IAM)** → **ロールの割り当て** に、グループと「Cognitive Services OpenAI User」が表示されること。

### A4. Microsoft 365 Copilot のライセンス（Entra／M365 管理者）

Work IQ を使う利用者に、Microsoft 365 管理センターの **ユーザー** → **アクティブなユーザー** → 利用者 → **ライセンスとアプリ** で **Microsoft 365 Copilot** を割り当てます。Work IQ を使わない利用者には不要です。割り当ててから使えるようになるまで、時間がかかることがあります。

### A5. Work IQ CLI への管理者の同意（Entra／M365 管理者・テナントで1回）

Work IQ CLI は、メール・会議・Teams・ファイルを読むための Microsoft Graph の委任された権限（`Sites.Read.All`、`Mail.Read`、`Chat.Read` など）を使います。これらは管理者の同意が必要な権限なので、組織で初めて使う前に、次のいずれかの役割を持つ管理者が同意を与えます: グローバル管理者、特権ロール管理者、クラウド アプリケーション管理者、アプリケーション管理者。

1. ブラウザーで次の URL を開きます（`<テナント ID>` は組織のテナント ID またはドメイン）。

   ```text
   https://login.microsoftonline.com/<テナント ID>/adminconsent?client_id=ba081686-5d24-4bc6-a0d6-d034ecffed87
   ```

2. 管理者のアカウントでサインインし、要求されたアクセス許可を確認して **承諾** を押します。
3. `AADSTS650052` や「アクセスが拒否されました」と出る場合は、Work IQ の関連サービスがテナントにまだ登録されていません。Microsoft の手順にあるスクリプト（`Enable-WorkIQToolsForTenant.ps1`）で登録と同意をまとめて行います。

手順の原文と、同意の別の方法（Entra 管理センターの **エンタープライズ アプリケーション** → 「Work IQ CLI」 → **アクセス許可** → **管理者の同意を与えます**）は、[Work IQ のテナント管理者向けガイド（Microsoft）](https://github.com/microsoft/work-iq/blob/main/ADMIN-INSTRUCTIONS.md)にあります。

**確認（Entra／M365 管理者）:** Entra 管理センターの **エンタープライズ アプリケーション** に「Work IQ CLI」があり、**アクセス許可** に組織への管理者の同意が表示されること。同意をしていない組織では、利用者が初めて Work IQ CLI でサインインしたときに、管理者の承認が必要という旨の画面が表示され、検証が失敗します。

> BAS 自身のためのアプリの登録や同意は不要です。ここで同意するのは Microsoft の Work IQ CLI です。Work IQ を使わない組織では、A4・A5 は不要です。

### A6. 条件付きアクセス（Entra／M365 管理者）

BAS のサインインは、利用者の PC のブラウザーで行います。条件付きアクセスで次を制限している組織では、試験利用者でサインインできることを確かめてください。

| 確認すること | 止まる場合の症状 | 対処 |
|---|---|---|
| 「Microsoft Azure CLI」（`04b07795-…`）へのサインインを制限していないか | Foundry のサインインで `AADSTS53003` などのエラー | 利用者グループを許可する。または、組織でパブリック クライアントを登録し、そのアプリ ID を配る（下記） |
| 準拠済みデバイス・ハイブリッド参加を必須にしていないか | 個人の PC・管理外の PC でサインインできない | 管理対象の PC で使う |
| 多要素認証 | サインインのたびに確認がある | 通常どおり。BAS は更新トークンを暗号化して保存するので、毎回は求めません |

**Azure CLI のクライアントを許可できない組織:** Entra 管理センターでパブリック クライアントのアプリを登録し（プラットフォーム「モバイル アプリケーションとデスクトップ アプリケーション」、リダイレクト URI `http://localhost`、**パブリック クライアント フローを許可** を「はい」、API のアクセス許可に Azure Service Management と Azure Cognitive Services の委任 `user_impersonation`）、そのアプリケーション（クライアント）ID を IT に渡します。IT は配布フォルダーの `network.json` に次を書きます（環境変数 `BAS_ENTRA_CLIENT_ID` でも指定できます）。

```json
{
  "entraClientId": "<アプリケーション (クライアント) ID>"
}
```

利用者の事前チェックで `[情報] Entra ID のクライアント / client: <ID> (BAS_ENTRA_CLIENT_ID)` と表示されれば反映されています（`network.json` の値も、この名前で表示されます）。

### A7. zip の入手・検証・Work IQ CLI の同梱・実行の許可（IT）

1. **入手:** [Releases](https://github.com/dahatake/Business-Analytics-Studio/releases/latest) から、PC に合う zip（Intel・AMD の PC は `-win-x64.zip`、Arm の PC は `-win-arm64.zip`）を入手します。
2. **検証:** ハッシュと作成元を確かめます（[ポータブル版の手順書「ファイルの確認」](../site/guide.md#verify)）。

   ```powershell
   Get-FileHash .\BusinessAnalyticsStudio-<版>-win-x64.zip -Algorithm SHA256
   gh attestation verify .\BusinessAnalyticsStudio-<版>-win-x64.zip --repo dahatake/Business-Analytics-Studio
   ```

3. **Work IQ CLI を同梱する（Work IQ を使う場合）:** 利用者の PC が npm レジストリ（`registry.npmjs.org`）に接続できない、または署名済みのプログラムしか実行できない場合は、Microsoft の Work IQ CLI の実行ファイルを zip を展開したフォルダーの `tools\workiq\workiq.exe` に置いてから配布します。実行ファイルは、管理用 PC で `npx -y @microsoft/workiq --help` を一度実行すると、npm のキャッシュ（`%LOCALAPPDATA%\npm-cache\_npx\…\node_modules\@microsoft\workiq\bin\win-x64\workiq.exe`。Arm の PC 用は `bin\win-arm64\workiq.exe`）にあります。Microsoft の署名付きです。配布する前に、Work IQ CLI の使用許諾契約（[Work IQ（Microsoft）](https://github.com/microsoft/work-iq)）を組織で確認してください。BAS は次の順に Work IQ CLI を探します。

   | 順 | 場所 | 用途 |
   |---|---|---|
   | 1 | 環境変数 `BAS_WORKIQ_CLI` | IT が任意の場所を指定する |
   | 2 | `<展開したフォルダー>\tools\workiq\workiq.exe` | zip と一緒に配る |
   | 3 | `%LOCALAPPDATA%\BusinessAnalyticsStudio\tools\workiq\workiq.exe` | 新しい版の BAS に置き換えても残す |
   | 4 | `npx -y @microsoft/workiq mcp` | 置かない場合（npm レジストリへの接続が必要） |

4. **実行の許可:** アプリケーション制御（AppLocker・App Control for Business／WDAC）を使っている組織では、次の実行を許可します。パス規則より**発行元（署名者）規則**をおすすめします。展開先が利用者ごとに違っても同じ規則で許可できます。

   | ファイル | 署名者 | 役割 |
   |---|---|---|
   | `runtime\node.exe` | OpenJS Foundation | BAS の本体を動かす |
   | `tools\workiq\workiq.exe` | Microsoft Corporation | Work IQ CLI |
   | `start.cmd` | なし（スクリプト） | 起動用。スクリプトを禁止している組織では使わず、下の「ショートカットで起動する」を使う |

   GitHub Copilot 用の部品（署名のないネイティブ モジュールを含む）を使わない組織では、`--no-copilot` で作った zip を配ると、許可の対象を上の署名付きファイルだけにできます（開発環境で `node scripts/portable.ts --target win-x64 --no-copilot`）。

5. **配布:** 展開したフォルダーごと（または zip のまま）、Intune・ファイル共有などで配ります。利用者のフォルダー（例: `%USERPROFILE%\Documents`）に置けば、管理者権限は不要です。OneDrive などの同期フォルダーは避けてください。
6. **確認（IT）:** 組織の標準 PC と一般ユーザーのアカウントで、下の「U2. 事前チェック」を実行し、`結果: 起動できます` になることを確かめます。`AppLocker` などで止まる場合は、付録の「IT 向けの確認コマンド」を使います。

### A8. 通信の許可（IT）

利用者の PC から、次の HTTPS（443）の接続先に到達できるようにします。プロキシは OS の設定（PAC・WPAD を含む）を自動で使います。TLS 検査をするプロキシでは、組織のルート証明書が OS の証明書ストアにあれば、そのまま使えます。

| 接続先 | 用途 | 必要な場合 |
|---|---|---|
| `login.microsoftonline.com` | Microsoft Entra ID のサインイン | 常に |
| `management.azure.com` | 使える Foundry リソースとデプロイの一覧 | 常に |
| `<リソース名>.openai.azure.com`、`<リソース名>.services.ai.azure.com` | Foundry のモデル呼び出し | 常に |
| `workiq.svc.cloud.microsoft` | Work IQ | Work IQ を使う場合 |
| `registry.npmjs.org` | Work IQ CLI の取得 | Work IQ CLI を同梱しない場合だけ |

BAS 自体は `127.0.0.1` でだけ待ち受け、外部から接続されることはありません。NTLM・Kerberos 認証だけを受け付けるプロキシには対応していないので、接続先を認証なしで許可するか、基本認証のプロキシ URL を `network.json` の `"proxy"` に指定します。

### A9. 利用者に伝えること（管理者 → 利用者）

次をまとめて利用者に送ります。

- 配布フォルダー（または zip）の場所
- テナント（組織名またはテナント ID）
- Foundry リソース名とデプロイ名（例: `bas-contoso`、`gpt-6.2-sol`）
- 「BAS 利用者のグループに追加済み」であること
- Work IQ を使うか（使う場合は、Microsoft 365 Copilot のライセンスを割り当て済みであること）
- 困ったときの連絡先と、事前チェックの結果ファイル `preflight.txt` を送ってほしいこと

## 利用者がすること

### U1. zip のブロックを解除して展開する

zip を受け取ったら、展開する**前に**ブロックを解除します。これをしないと、起動時に警告が出たり、組織の設定によっては起動できなかったりします。

1. zip を右クリック → **プロパティ** を開きます。
2. **全般** タブの下にある「セキュリティ: このファイルは他のコンピューターから取得したものです」の **許可する** にチェックを入れ、**OK** を押します。

   ![zip のプロパティで「許可する」にチェックを入れる](screenshots/10-unblock-zip.png)

3. zip を右クリック → **すべて展開** で、自分のフォルダー（例: ドキュメント）に展開します。

IT が展開済みのフォルダーを配った場合、この手順は不要です。

### U2. 事前チェックを実行する（起動しないで確認）

起動する前に、この PC で止まりそうな点を確認します。展開したフォルダーでターミナルを開き、次を実行します（`start.cmd` を実行できない PC は、下の「ショートカットで起動する」で `--check` 付きのショートカットを使います）。

```bat
start.cmd --check
```

![事前チェックの結果。すべて OK で「起動できます」](screenshots/10-check-report.png)

| 表示 | 意味 | 次にすること |
|---|---|---|
| `[OK]` | 問題なし | なし |
| `[情報]` | 参考情報（使う経路・設定） | なし |
| `[注意]` | 起動はできるが、一部の機能が止まるおそれ | 表示された説明に従うか、`preflight.txt` を IT に送る |
| `[NG]` | このままでは起動・接続できない | `preflight.txt` を IT に送る |

最後の行が `結果: 起動できます` なら次に進みます。結果はデータの保存先の `preflight.txt` にも保存されるので、困ったときはこのファイルをそのまま IT に送ってください。

主な確認項目:

| 項目 | 確認すること | `[NG]`／`[注意]` のときの担当 |
|---|---|---|
| Node.js ランタイム・アプリ本体 | 同梱の `runtime\node.exe` とアプリがそろっているか | 利用者（展開し直す） |
| インターネットから来たファイルの印 | ブロックが残っていないか | 利用者（U1 をやり直す） |
| 署名 | `node.exe`・`workiq.exe` の署名者 | IT |
| PowerShell | 制約付き言語モードか（秘密情報の暗号化に影響） | IT |
| 秘密情報の保護 | Windows の DPAPI を使えるか | IT |
| データの保存先 | 書き込めるか、OneDrive の中でないか | 利用者（`--data-dir` で別の場所を指定） |
| 待ち受けポート | `127.0.0.1` のポートが空いているか | 利用者（`--port <番号>`） |
| 接続 | サインインと Azure に到達できるか | IT（A8） |
| Work IQ CLI | どの Work IQ CLI を使うか | IT（A7 の 3） |
| Entra ID のクライアント | 使うサインインのクライアント | Entra／M365 管理者（A6） |

### U3. 起動する

`start.cmd` をダブルクリックします。黒いウィンドウ（BAS の中継プロセス）が開き、続いて既定のブラウザーで BAS が開きます。黒いウィンドウは使い終わるまで閉じないでください。閉じると BAS が終了します。

![起動したときの黒いウィンドウ。アドレス・データの保存先・ネットワークの経路が表示される](screenshots/10-started.png)

アドレスのポート番号は、空いているポートによって変わります（通常は `4300`）。2回目からも `start.cmd` をダブルクリックするだけです。

#### ショートカットで起動する（スクリプトの実行が禁止されている PC）

`start.cmd` を開いても何も起きない、または「管理者によってブロックされています」と出る場合は、EXE への**ショートカット**で起動します。

1. 展開したフォルダーの `runtime` を開き、`node.exe` を右クリック → **その他のオプションを確認** → **ショートカットの作成** を選びます。デスクトップなど好きな場所に移動し、名前を「Business Analytics Studio」に変えます。
2. ショートカットを右クリック → **プロパティ** → **ショートカット** タブで、次のように設定します（`<展開先>` は展開したフォルダーの場所）。

   | 欄 | 値 |
   |---|---|
   | リンク先 | `"<展開先>\runtime\node.exe" --use-system-ca "<展開先>\server\main.mjs"` |
   | 作業フォルダー | `<展開先>` |

   ![ショートカットのプロパティ。リンク先に node.exe と server\main.mjs を指定する](screenshots/10-shortcut.png)

3. **OK** を押し、ショートカットをダブルクリックします。`start.cmd` と同じように起動します。
4. 事前チェック用には、同じ手順でもう1つショートカットを作り、リンク先の最後に ` --check` を付けます。

### U4. AI 設定で Foundry に Entra ID でサインインする

1. BAS の右上の **設定** → **AI 設定** を開き、接続先 **Microsoft Foundry**、認証方式 **Microsoft Entra ID** を選びます。
2. **Microsoft アカウントでサインイン** を押し、開いたブラウザーで職場のアカウントにサインインします。

   ![AI 設定で Microsoft Foundry と Microsoft Entra ID を選び、サインインする](screenshots/10-ai-entra-signin.png)

3. BAS に戻り、管理者から伝えられたテナント・Foundry リソース・デプロイを一覧から選びます。
4. 送信内容の説明を確認するチェックを入れ、**接続をテストして保存** を押します。「接続確認済み・保存済み」になれば完了です。

詳しい画面の説明は[第7章「Microsoft Entra ID で接続する」](07-real-data-pack.md#microsoft-entra-id-で接続するapi-キーなし)にあります。

| 表示 | 原因 | だれが何をするか |
|---|---|---|
| 一覧にリソースが出ない | テナントが違う、グループに入っていない、反映待ち | 利用者: 正しいテナントを選ぶ。Entra／M365 管理者: グループのメンバーを確認 |
| 「モデル呼び出し権限なし」 | グループへの追加が反映されていない | 利用者: 10分ほど待ち、AI 設定で**サインアウトしてサインインし直す** |
| サインインで `AADSTS` のエラー | 条件付きアクセス | Entra／M365 管理者（A6） |
| `429`（要求が多すぎる） | 利用者が増えてデプロイの容量が足りない | Azure 管理者: デプロイの容量を増やす（[第9章「5. クォータと費用」](09-admin-setup.md#5-クォータと費用)） |

### U5. Work IQ CLI を設定する（Work IQ を使う場合）

1. 同じ **AI 設定** の Work IQ の欄で、接続方法 **この PC の Work IQ CLI** を選び、**Work IQ CLI を使う** を押します。Foundry 経由の Work IQ はこの組織では使えないため、選べなくてもかまいません。

   ![AI 設定の Work IQ で「この PC の Work IQ CLI」を選ぶ](screenshots/10-ai-workiq-cli.png)

2. Work IQ CLI の使用許諾契約（EULA）を確認して同意し、**Work IQ の情報取得を検証** を押します。初回は Windows のアカウント（またはブラウザー）で Microsoft 365 へのサインインを求められます。同意とサインインは、利用者ごと・PC ごとに1回です。
3. 検証が OK になれば完了です。詳しくは[第7章「Work IQ で社内情報を加える」](07-real-data-pack.md#work-iq-で社内情報を加えるmicrosoft-foundry-のときだけ)を参照してください。

| 表示 | 原因 | だれが何をするか |
|---|---|---|
| サインインで「管理者の承認が必要」の画面 | テナントで Work IQ CLI に同意していない | Entra／M365 管理者（A5） |
| ライセンスがない旨のエラー | Microsoft 365 Copilot のライセンスがない | Entra／M365 管理者（A4） |
| Work IQ CLI を起動できない | `workiq.exe` がない、または npm レジストリに接続できない | IT（A7 の 3） |

### ネットワークを確認する

接続がうまくいかないときは、**AI 設定** の **ネットワークを確認** を押します。経路（直接・プロキシ）と、各接続先に到達できるかが表示されます。業務データや鍵は送りません。

![AI 設定のネットワークの確認。経路と各接続先への到達を表示する](screenshots/10-network-check.png)

`接続不可` の接続先があれば、画面の表示をそのまま IT に伝えます（A8）。

## 2人目以降の利用者を追加する

| # | だれが | すること | 確認 |
|---|---|---|---|
| 1 | Entra／M365 管理者（またはグループの所有者） | 利用者を「BAS Users」グループに追加する（[第9章「3. 社内ユーザーを追加・削除する」](09-admin-setup.md#3-社内ユーザーを追加削除する)） | メンバー一覧に表示される |
| 2 | Entra／M365 管理者 | Work IQ を使う場合は Microsoft 365 Copilot のライセンスを割り当てる | ライセンス欄に表示される |
| 3 | 管理者 | 「利用者に伝えること」（A9）を送る | 利用者が受け取る |
| 4 | 利用者 | U1〜U5 を行う | 「接続確認済み・保存済み」、Work IQ の検証 OK |

- **Azure の役割・Foundry リソース・Work IQ CLI への同意は、変更も追加もしません。** 組織で1回行えば、後から加わった利用者にも適用されます。
- グループへの追加は、利用者のアクセストークンが更新されたとき（サインインし直す、または約1時間後）に反映されます。追加直後に使う場合は、AI 設定でサインアウトしてサインインし直してもらいます。
- 社外の人（顧客の担当者など）は、先にテナントへゲストとして招待してから（[B2B コラボレーション ユーザーを追加する（Microsoft Learn）](https://learn.microsoft.com/entra/external-id/add-users-administrator)）、グループに追加します。ゲストは BAS の AI 設定で、招待した側のテナントを選びます。
- 利用者が増えて応答が遅い、`429` が出る場合は、Azure 管理者がデプロイの容量を増やします。

## 利用者がやめるとき・PC を替えるとき

| 場面 | だれが | すること |
|---|---|---|
| 利用をやめる・異動・退職 | Entra／M365 管理者 | グループから外す。必要なら Microsoft 365 Copilot のライセンスを外す。トークンの有効期限（約1時間）までは呼び出せる場合がある |
| 利用をやめる | 利用者 | AI 設定でサインアウトし、展開したフォルダーと `%LOCALAPPDATA%\BusinessAnalyticsStudio` を削除する（インストールしていないので、アンインストールは不要） |
| PC を替える | 利用者 | 新しい PC で U1〜U5。データは BAS のバックアップ（[第8章](08-meetings-and-backup.md)）で移す。保存した秘密情報は PC に紐づいて暗号化されているので移せません。サインインし直します |
| 新しい版にする | IT → 利用者 | 新しい zip を配り、同じ手順で展開する。データは別の場所にあるので残ります。`tools\workiq\workiq.exe` を展開フォルダーに置いていた場合は、新しいフォルダーにも置く（または `%LOCALAPPDATA%\BusinessAnalyticsStudio\tools\workiq` に置いておく） |
| 組織で利用をやめる | Azure 管理者・Entra／M365 管理者 | [第9章「片付ける」](09-admin-setup.md#片付けるbas-をやめるとき)。リソースグループとグループを削除する |

## 付録：IT 向けの確認コマンド

利用者の PC（一般ユーザー）で実行します。インストールは不要です。

```powershell
# 署名者の確認（Valid と発行元が表示される）
Get-AuthenticodeSignature "<展開先>\runtime\node.exe", "<展開先>\tools\workiq\workiq.exe" | Format-List Status, SignerCertificate

# インターネットから来た印が残っていないか（何も表示されなければ解除済み）
Get-Item "<展開先>\runtime\node.exe" -Stream Zone.Identifier -ErrorAction SilentlyContinue

# AppLocker でこのユーザーが実行できるか
Get-AppLockerPolicy -Effective | Test-AppLockerPolicy -Path "<展開先>\runtime\node.exe", "<展開先>\tools\workiq\workiq.exe" -User $env:USERNAME

# App Control for Business（WDAC）でブロックされた記録（3077 はブロック、3076 は監査モードの記録）
Get-WinEvent -LogName "Microsoft-Windows-CodeIntegrity/Operational" -MaxEvents 50 | Where-Object Id -in 3076, 3077 | Format-List TimeCreated, Id, Message

# PowerShell の言語モード（ConstrainedLanguage のとき、秘密情報の暗号化は別の方法に切り替わる）
$ExecutionContext.SessionState.LanguageMode
```

参考: [AppLocker の Test-AppLockerPolicy（Microsoft Learn）](https://learn.microsoft.com/powershell/module/applocker/test-applockerpolicy)、[App Control のイベント ID（Microsoft Learn）](https://learn.microsoft.com/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations)

## 画面について

この章のスクリーンショットは、配布用の zip（`win-arm64`、Copilot 部品なし）を `C:\Users\Public\BAS-guide` に展開し、一般ユーザーで実行して 2026-11-29 に撮影しました。サインイン前の状態で、アカウントやテナントの情報は含みません。撮り直すときは `node scripts/guide-screenshots-locked-down.ts --zip <zip> [--workiq <workiq.exe>]` を実行します。

**前:** [第9章 管理者向け：AzureとGitHub Copilotの準備・社内ユーザーの追加](09-admin-setup.md)

**次:** [ユーザーガイド目次](README.md)
