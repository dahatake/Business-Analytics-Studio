import type { LText } from '../../data/schema.ts';

/**
 * FR-394: Microsoft products a solution draft may propose. Names are the current official names checked on Microsoft Learn
 * (`learn`); `aliases` are retired or earlier names that are rewritten to the current one. A name outside this catalog
 * is never stored by a Copilot draft, so a model cannot invent a product.
 */
export interface MsProduct {
  name: string;
  aliases?: readonly string[];
  capability: LText;
  /** Wording in an issue, cause, KPI or solution that this product's capability acts on (Japanese and English). */
  fit: RegExp;
  learn: string;
}

const p = (name: string, ja: string, en: string, fit: RegExp, learn: string, aliases?: string[]): MsProduct => ({ name, capability: { ja, en }, fit, learn, ...(aliases ? { aliases } : {}) });

export const MS_PRODUCTS: readonly MsProduct[] = [
  p('Microsoft 365 Copilot', 'Word・Excel・Teams・Outlook 上で社内データに基づく要約・下書き・検索を行う', 'Summarizes, drafts and searches over work data inside Word, Excel, Teams and Outlook',
    /文書作成|資料作成|議事録|要約|下書き|メール|会議|属人|ナレッジ|知識|summar|draft|meeting|minutes|e-?mail|know-?how|knowledge/i, 'https://learn.microsoft.com/copilot/microsoft-365/microsoft-365-copilot-overview', ['Copilot for Microsoft 365']),
  p('Microsoft Copilot Studio', 'ノーコードで業務エージェントを作り、問い合わせ対応や承認依頼を Teams 等から自動化する', 'Builds business agents with low code that answer requests and run approvals from Teams and other channels',
    /問い合わせ|問合せ|一次対応|受付|依頼|窓口|チャット|エージェント|ヘルプデスク|FAQ|inquir|\brequests?\b|intake|help ?desk|chat|agent/i, 'https://learn.microsoft.com/microsoft-copilot-studio/', ['Power Virtual Agents']),
  p('Microsoft Foundry', 'モデル・エージェント・評価を一元管理し、業務固有の AI エージェントを開発・運用する', 'Builds, evaluates and runs custom AI agents and models in one managed platform',
    /生成 ?AI|エージェント|自動判断|推論|LLM|generative|agentic|reasoning|custom AI/i, 'https://learn.microsoft.com/azure/foundry/what-is-foundry', ['Azure AI Foundry', 'Azure AI Studio']),
  p('Foundry Agent Service', 'ツール・社内データに接続した AI エージェントをマネージドで実行・拡張する', 'Runs AI agents connected to tools and company data as a managed service',
    /自律|多段階|ワークフロー.*AI|multi-?step|autonomous/i, 'https://learn.microsoft.com/azure/foundry/agents/overview', ['Azure AI Agent Service']),
  p('Azure OpenAI', 'GPT 系モデルで文章生成・要約・分類・抽出を API として組み込む', 'Embeds GPT models for generation, summarization, classification and extraction through an API',
    /分類|抽出|自動生成|文章|classif|extract|generat/i, 'https://learn.microsoft.com/azure/ai-foundry/openai/overview', ['Azure OpenAI Service']),
  p('Foundry IQ (Azure AI Search)', '社内文書をベクトル・ハイブリッド検索し、エージェントの回答根拠として取り出す', 'Retrieves company documents with vector and hybrid search as grounding for agents',
    /検索|探す|見つから|規程|マニュアル|手順書|文書|search|find|manual|procedure|document/i, 'https://learn.microsoft.com/azure/foundry/agents/concepts/what-is-foundry-iq', ['Azure AI Search', 'Azure Cognitive Search', 'Foundry IQ']),
  p('Azure Document Intelligence', '帳票・PDF から項目・表を読み取り、構造化データにする', 'Extracts fields and tables from forms and PDFs into structured data',
    /帳票|伝票|請求書|注文書|PDF|紙|手入力|転記|OCR|\bforms?\b|invoice|paper|manual entry|re-?key/i, 'https://learn.microsoft.com/azure/ai-services/document-intelligence/', ['Azure AI Document Intelligence', 'Form Recognizer', 'Azure Form Recognizer']),
  p('Azure Content Understanding', '文書・画像・音声・動画から業務項目を抽出する', 'Extracts business fields from documents, images, audio and video',
    /動画|音声|録音|画像.*文書|video|audio|recording/i, 'https://learn.microsoft.com/azure/ai-services/content-understanding/'),
  p('Azure Speech', '通話・会議の音声を文字起こしし、翻訳・音声応答に使う', 'Transcribes calls and meetings and powers translation and voice responses',
    /通話|電話|コール|音声|\bcalls?\b|phone|voice|speech/i, 'https://learn.microsoft.com/azure/ai-services/speech-service/', ['Azure AI Speech']),
  p('Azure Translator', '文書・テキストを多言語に翻訳する', 'Translates documents and text into many languages',
    /翻訳|多言語|海外|英語|translat|multilingual|overseas/i, 'https://learn.microsoft.com/azure/ai-services/translator/', ['Azure AI Translator']),
  p('Azure Language', '問い合わせ・声の文章から意図・感情・要点を抽出する', 'Extracts intent, sentiment and key phrases from inquiries and feedback',
    /クレーム|苦情|顧客の声|感情|意図|complaint|feedback|sentiment|intent/i, 'https://learn.microsoft.com/azure/ai-services/language-service/', ['Azure AI Language']),
  p('Azure Vision', '画像・映像から物体や状態を認識し、目視確認を代替する', 'Recognizes objects and conditions in images and video to replace visual checks',
    /画像|外観|目視|検査|カメラ|映像|image|visual|inspection|camera/i, 'https://learn.microsoft.com/azure/ai-services/computer-vision/', ['Azure AI Vision', 'Computer Vision', 'Azure Computer Vision']),
  p('Azure Machine Learning', '需要予測・異常検知・最適化などの機械学習モデルを学習・運用する', 'Trains and operates machine learning models for forecasting, anomaly detection and optimization',
    /予測|需要|異常|故障|最適化|機械学習|forecast|demand|anomal|failure|optimi[sz]|machine learning/i, 'https://learn.microsoft.com/azure/machine-learning/'),
  p('Microsoft Fabric', '散在するデータを OneLake に統合し、分析・リアルタイム監視の基盤にする', 'Unifies scattered data in OneLake as the base for analytics and real-time monitoring',
    /データ|散在|統合|集計|分断|サイロ|Excel|リアルタイム|data|silo|unif|integrat|real-?time|spreadsheet/i, 'https://learn.microsoft.com/fabric/fundamentals/microsoft-fabric-overview'),
  p('Power BI', 'KPI をダッシュボードで可視化し、状況と進捗を共有する', 'Visualizes KPIs on dashboards so status and progress are shared',
    /可視化|見える化|ダッシュボード|レポート|KPI|進捗|状況把握|visuali[sz]|dashboard|report|progress|visibility/i, 'https://learn.microsoft.com/power-bi/fundamentals/power-bi-overview'),
  p('Power Automate', '承認・通知・転記などの定型手順をワークフローで自動化する', 'Automates approvals, notifications and copying steps as workflows',
    /承認|申請|合意|ゲート|通知|手作業|定型|転記|ワークフロー|漏れ|抜け|approv|sign-?off|\bgates?\b|notif|manual|routine|workflow|handoff/i, 'https://learn.microsoft.com/power-automate/'),
  p('Power Apps', '紙や Excel の入力・管理を業務アプリに置き換え、入力漏れを防ぐ', 'Replaces paper and spreadsheet entry with business apps that prevent missing input',
    /入力|台帳|管理表|紙|アプリ|現場|チェックリスト|entry|ledger|paper|\bapps?\b|checklist|field work/i, 'https://learn.microsoft.com/power-apps/powerapps-overview'),
  p('Microsoft Dataverse', '業務アプリのデータを権限付きで一元管理する', 'Stores business app data in one governed place with permissions',
    /マスタ|一元管理|重複|履歴|master data|single source|duplicate|history/i, 'https://learn.microsoft.com/power-apps/maker/data-platform/data-platform-intro'),
  p('Azure Logic Apps', '基幹システム・外部 API 間の連携を統合フローで自動化する', 'Automates integration between core systems and external APIs',
    /連携|基幹|\bAPIs?\b|システム間|\bEDI\b|取引先|integrat|interface|core system|partner/i, 'https://learn.microsoft.com/azure/logic-apps/logic-apps-overview'),
  p('Azure Functions', 'イベント駆動の処理をサーバー管理なしで実行する', 'Runs event-driven processing without managing servers',
    /バッチ|イベント|定期実行|batch|event-driven|scheduled/i, 'https://learn.microsoft.com/azure/azure-functions/functions-overview'),
  p('Dynamics 365 Sales', '商談・顧客接点を記録し、営業プロセスの段階と次の行動を管理する', 'Records deals and customer touchpoints and manages sales stages and next actions',
    /営業|商談|顧客接触|顧客接点|案件|見積|sales|deal|opportunit|quote|proposal|customer contact/i, 'https://learn.microsoft.com/dynamics365/sales/overview'),
  p('Dynamics 365 Customer Service', '問い合わせをケースとして一元管理し、対応履歴と SLA を追跡する', 'Manages inquiries as cases with history and SLA tracking',
    /問い合わせ|サポート|\bSLA\b|対応履歴|ケース|support|\bcases?\b|service level/i, 'https://learn.microsoft.com/dynamics365/customer-service/overview'),
  p('Dynamics 365 Field Service', '現場作業の割当・訪問・保全を計画し、作業記録を残す', 'Schedules field work, visits and maintenance and records the work done',
    /保全|保守|点検|訪問|現場作業|maintenance|inspection visit|field service|technician/i, 'https://learn.microsoft.com/dynamics365/field-service/overview'),
  p('Dynamics 365 Supply Chain Management', '在庫・生産・物流の計画と実績を一体で管理する', 'Plans and tracks inventory, production and logistics together',
    /在庫|生産|調達|物流|受注|出荷|リードタイム|欠品|inventory|production|procure|logistics|lead time|stock-?out/i, 'https://learn.microsoft.com/dynamics365/supply-chain/'),
  p('Dynamics 365 Finance', '請求・入金・会計処理を自動化し、締めを早める', 'Automates invoicing, payments and accounting to close faster',
    /請求|入金|消込|会計|経理|締め|債権|invoice|payment|accounting|finance|\bclos(e|ing)\b|receivable/i, 'https://learn.microsoft.com/dynamics365/finance/'),
  p('Microsoft Teams', '関係者の会話・会議・ファイルを 1 つのチームに集め、連絡漏れを防ぐ', 'Brings stakeholders\' chats, meetings and files into one team to avoid missed communication',
    /連絡|共有|コミュニケーション|部門間|調整|情報共有|communicat|collaborat|cross-?department|coordinat/i, 'https://learn.microsoft.com/microsoftteams/teams-overview'),
  p('Microsoft SharePoint', '文書を版管理付きで共有し、最新版を 1 か所に置く', 'Shares documents with versioning so the latest version lives in one place',
    /版管理|最新版|文書管理|ファイル共有|version|document management|file shar/i, 'https://learn.microsoft.com/sharepoint/introduction'),
  p('Microsoft Purview', '機密データを分類・ラベル付けし、持ち出しと過剰共有を防ぐ', 'Classifies and labels sensitive data to prevent leaks and oversharing',
    /機密|個人情報|コンプライアンス|監査|情報漏えい|ガバナンス|confidential|personal data|complian|audit|leak|governance/i, 'https://learn.microsoft.com/purview/purview'),
  p('Microsoft Entra ID', 'ID と条件付きアクセスで、誰が何にアクセスできるかを統制する', 'Controls who can access what with identities and Conditional Access',
    /権限|アクセス権|\bID\b|認証|退職|access|identit|authenticat|permission/i, 'https://learn.microsoft.com/entra/fundamentals/whatis', ['Azure Active Directory', 'Azure AD']),
  p('Azure IoT Operations', '設備・センサーのデータを現場で収集・正規化してクラウドに送る', 'Collects and normalizes machine and sensor data at the edge and sends it to the cloud',
    /設備|センサー|稼働|IoT|装置|machine|sensor|equipment|uptime/i, 'https://learn.microsoft.com/azure/iot-operations/overview-iot-operations'),
  p('Azure Digital Twins', '設備・拠点の関係をモデル化し、状態をシミュレーションする', 'Models assets and sites and their relationships to simulate their state',
    /デジタルツイン|シミュレーション|エネルギー|電力|digital twin|simulat|energy|power use/i, 'https://learn.microsoft.com/azure/digital-twins/overview'),
];

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/^microsoft\s+/, '').replace(/[\s\-–—_]+/g, ' ').trim();
const BY_NAME = new Map<string, MsProduct>(MS_PRODUCTS.flatMap((item) => [item.name, ...(item.aliases ?? [])].map((n) => [norm(n), item] as const)));

/** The catalog entry for a product name or one of its earlier names; undefined outside the catalog. */
export const findProduct = (name: string): MsProduct | undefined => BY_NAME.get(norm(name));
/** The current official name, or null when the name is not a catalogued Microsoft product. */
export const canonicalProduct = (name: string): string | null => findProduct(name)?.name ?? null;
/** Catalogued products only, current names, no duplicates, in the given order. */
export const sanitizeProducts = (names: readonly string[], allowed?: readonly string[]): string[] => [...new Set(names.flatMap((n) => canonicalProduct(n) ?? []))].filter((n) => !allowed || allowed.includes(n));

/** Text without Microsoft product names, so numbers inside names (Microsoft 365, Dynamics 365) are not taken as claims. */
export const withoutProductNames = (text: string): string => text.replace(/\b(?:Microsoft|Dynamics|Office)\s*365\b/gi, ' ');

/** The catalog as sent to Copilot: it chooses only from these names. */
export const productCatalog = (lang: 'ja' | 'en') => MS_PRODUCTS.map((item) => ({ name: item.name, capability: item.capability[lang] }));

/** One proposed product and why: which capability acts on which issue, cause or KPI wording. */
export interface ProductPick { name: string; reason: LText }

export interface RulePickOptions {
  max?: number;
  /** Only these names may be picked (the catalog given to the form). */
  allowed?: readonly string[];
  /** What the solution addresses (an issue name), quoted in the reason. */
  subject?: LText;
}

/**
 * Rule fallback (labelled provisional): products whose fit wording appears in the text, strongest match first. A product
 * matched less than half as often as the best one is left out, so a single passing word does not add a product.
 */
export function ruleProducts(text: string, { max = 3, allowed, subject }: RulePickOptions = {}): (ProductPick & { matched: string })[] {
  const usable = MS_PRODUCTS.filter((item) => !allowed || allowed.includes(item.name));
  const scored = usable.flatMap((item, order) => {
    const hits = [...text.matchAll(new RegExp(item.fit.source, 'gi'))].map((m) => m[0]);
    return hits.length ? [{ item, order, hits }] : [];
  }).sort((a, b) => b.hits.length - a.hits.length || a.order - b.order);
  const top = scored[0]?.hits.length ?? 0;
  const ranked = scored.filter((x) => x.hits.length * 2 >= top).slice(0, max);
  const fallback = usable.find((item) => item.name === 'Power Automate');
  const picks = ranked.length ? ranked : fallback ? [{ item: fallback, order: 0, hits: [] as string[] }] : [];
  const about = { ja: subject ? `課題「${subject.ja}」の` : '', en: subject ? ` of the issue "${subject.en}"` : '' };
  return picks.map(({ item, hits }) => {
    // Quote the word in the reason's own language when the text has one.
    const ja = hits.find((h) => /[^ -~]/.test(h)) ?? hits[0] ?? '';
    const en = hits.find((h) => !/[^ -~]/.test(h)) ?? hits[0] ?? '';
    const cap = { ja: item.capability.ja, en: item.capability.en.charAt(0).toLowerCase() + item.capability.en.slice(1) };
    return {
      name: item.name,
      matched: hits[0] ?? '',
      reason: hits.length
        ? { ja: `${about.ja}記述にある「${ja}」に対し、${cap.ja}機能が直接作用するため（規則による仮の選定。要確認）。`, en: `It ${cap.en}, which acts directly on "${en}" in the wording${about.en} (provisional rule-based selection; to be confirmed).` }
        : { ja: `${about.ja}記述に製品と対応する語がないため、手順の標準化に共通する機能（${cap.ja}）を仮に置いた（規則による仮の選定。要確認）。`, en: `No wording${about.en} matched a product, so a capability common to standardizing a procedure (it ${cap.en}) is set provisionally (provisional rule-based selection; to be confirmed).` },
    };
  });
}

/** The stored reason: one line per product, "product: reason". */
export const productReasonText = (picks: readonly ProductPick[]): LText => ({
  ja: picks.map((x) => `・${x.name}: ${x.reason.ja}`).join('\n'),
  en: picks.map((x) => `- ${x.name}: ${x.reason.en}`).join('\n'),
});

/** Solution types (strategy) where software is expected; process/people/asset/partner may stand without a product. */
export const productTypes = new Set(['digital', 'prompt', 'agent']);
