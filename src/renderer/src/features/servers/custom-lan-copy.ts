import type { TranslatedLocale } from "@openbot/i18n";

export interface CustomLanCopy {
  tabTitle: string;
  tabDescription: string;
  searchKeywords: readonly string[];
  lanRemoteReconnectNote: string;
  smallPaymentSection: string;
  smallPaymentLoadFailed: string;
  smallPaymentSaveFailed: string;
  enabledTitle: string;
  enabledDescription: string;
  maxCnyTitle: string;
  maxCnyDescription: string;
  maxCnyUnit: string;
  maxCnyInvalid: string;
  allowFxTitle: string;
  allowFxDescription: (bufferPct: number) => string;
  priceThresholdTitle: string;
  priceThresholdDescription: string;
  priceThresholdUnlimited: string;
  priceThresholdInvalid: string;
  directOnlyTitle: string;
  directOnlyDescription: string;
  blockAutoRenewTitle: string;
  blockAutoRenewDescription: string;
  agentsRowTitle: string;
  agentsRowDescription: string;
  agentsDialogTitle: string;
  agentsDialogListLabel: string;
  agentsLoading: string;
  agentsEmptyServer: string;
  agentsTriggerAria: (selected: number, total: number) => string;
}

const ZH_COPY: CustomLanCopy = {
  tabTitle: "自定义",
  tabDescription: "自维护局域网版专属设置：局域网直连路由与小额付款免授权。",
  searchKeywords: [
    "自定义",
    "局域网",
    "优先地址",
    "强制局域网",
    "小额付款",
    "免授权",
    "限额",
    "custom",
    "lan",
    "payment",
  ],
  lanRemoteReconnectNote:
    "提示：远程保存局域网地址或切换「强制仅局域网」后，当前远端连接会短暂断开并自动重连；请确保新列表包含当前可达的内网或 Tailscale 地址。",
  smallPaymentSection: "小额付款免授权",
  smallPaymentLoadFailed: "无法加载小额付款免授权设置。",
  smallPaymentSaveFailed: "保存小额付款免授权设置失败。",
  enabledTitle: "启用小额付款免授权",
  enabledDescription: "仅对下方已勾选的助手生效；默认关闭，随时可一键熔断。首次填卡、Link 与 NEAR 仍受代码层审批保护。",
  maxCnyTitle: "免授权限额（人民币等值）",
  maxCnyDescription: "按结算页最终实付总额（含运费、税费、优惠后应付）判定，默认 ¥200。",
  maxCnyUnit: "CNY",
  maxCnyInvalid: "请输入 1 到 100000 之间的有效金额。",
  allowFxTitle: "支持等值外币折算",
  allowFxDescription: (bufferPct) =>
    `使用 24 小时公共参考汇率缓存并叠加 +${bufferPct}% 汇差保守缓冲折算；汇率缺失或过期时自动回退为人工确认。`,
  priceThresholdTitle: "限制涨价幅度",
  priceThresholdDescription: "开启后，若结算价高于预期价超过设定百分比，即使未超限额也会停下确认；关闭表示不限。",
  priceThresholdUnlimited: "不限",
  priceThresholdInvalid: "请输入 0 到 500 之间的百分比。",
  directOnlyTitle: "仅本人私聊生效",
  directOnlyDescription: "默认开启：屏蔽定时例程、群聊/频道、外部聊天与队友转派，防止提示词注入诱导静默下单。",
  blockAutoRenewTitle: "拦截自动续费与订阅",
  blockAutoRenewDescription: "无论金额大小，涉及自动续费、会员订阅或周期扣款均强制弹窗确认。",
  agentsRowTitle: "可用免授权的助手",
  agentsRowDescription: "默认不勾选任何助手（零隐式授权）；新建助手默认无权，需手动勾选才生效。",
  agentsDialogTitle: "免授权限额",
  agentsDialogListLabel: "可用小额付款免授权的助手",
  agentsLoading: "加载中…",
  agentsEmptyServer: "暂无助手",
  agentsTriggerAria: (selected, total) => `选择可用免授权的助手，当前已选 ${selected}/${total}`,
};

const ZH_HANT_COPY: CustomLanCopy = {
  tabTitle: "自訂",
  tabDescription: "自維護區域網路版專屬設定：區域網路直連路由與小額付款免授權。",
  searchKeywords: ["自訂", "區域網路", "小額付款", "免授權", "限額", "custom", "lan", "payment"],
  lanRemoteReconnectNote:
    "提示：遠端儲存區域網路位址或切換「強制僅區域網路」後，目前遠端連線會短暫中斷並自動重連；請確認新清單包含目前可達的內網或 Tailscale 位址。",
  smallPaymentSection: "小額付款免授權",
  smallPaymentLoadFailed: "無法載入小額付款免授權設定。",
  smallPaymentSaveFailed: "儲存小額付款免授權設定失敗。",
  enabledTitle: "啟用小額付款免授權",
  enabledDescription: "僅對下方已勾選的助手生效；預設關閉，隨時可一鍵停用。首次填卡、Link 與 NEAR 仍受程式層審批保護。",
  maxCnyTitle: "免授權限額（人民幣等值）",
  maxCnyDescription: "依結帳頁最終實付總額（含運費、稅費、折扣後應付）判定，預設 ¥200。",
  maxCnyUnit: "CNY",
  maxCnyInvalid: "請輸入 1 到 100000 之間的有效金額。",
  allowFxTitle: "支援等值外幣折算",
  allowFxDescription: (bufferPct) =>
    `使用 24 小時公開參考匯率快取並加上 +${bufferPct}% 保守匯差緩衝折算；匯率缺失或過期時自動回退人工確認。`,
  priceThresholdTitle: "限制漲價幅度",
  priceThresholdDescription: "開啟後，若結帳價高於預期價超過設定百分比，即使未超限額也會停下確認；關閉表示不限。",
  priceThresholdUnlimited: "不限",
  priceThresholdInvalid: "請輸入 0 到 500 之間的百分比。",
  directOnlyTitle: "僅本人私聊生效",
  directOnlyDescription: "預設開啟：屏蔽排程例程、群聊/頻道、外部聊天與隊友轉派。",
  blockAutoRenewTitle: "攔截自動續費與訂閱",
  blockAutoRenewDescription: "無論金額大小，涉及自動續費、會員訂閱或週期扣款皆強制彈窗確認。",
  agentsRowTitle: "可用免授權的助手",
  agentsRowDescription: "預設不勾選任何助手（零隱式授權）；新建助手預設無權，須手動勾選。",
  agentsDialogTitle: "免授權限額",
  agentsDialogListLabel: "可用小額付款免授權的助手",
  agentsLoading: "載入中…",
  agentsEmptyServer: "尚無助手",
  agentsTriggerAria: (selected, total) => `選擇可用免授權的助手，目前已選 ${selected}/${total}`,
};

const EN_COPY: CustomLanCopy = {
  tabTitle: "Custom",
  tabDescription: "Custom LAN edition settings: preferred LAN routing and small-payment auto-approval.",
  searchKeywords: [
    "custom",
    "lan",
    "preferred",
    "small payment",
    "auto-approve",
    "limit",
    "自定义",
    "局域网",
    "免授权",
  ],
  lanRemoteReconnectNote:
    "Note: saving LAN addresses or strict LAN mode remotely briefly drops and reconnects this session. Ensure the new list includes a reachable LAN or Tailscale address.",
  smallPaymentSection: "Small-payment auto-approval",
  smallPaymentLoadFailed: "Could not load small-payment auto-approval settings.",
  smallPaymentSaveFailed: "Could not save small-payment auto-approval settings.",
  enabledTitle: "Enable small-payment auto-approval",
  enabledDescription:
    "Applies only to selected agents below. Off by default for quick kill-switch. Code-level approvals (first-time fill_card, Link, NEAR) still apply.",
  maxCnyTitle: "Auto-approval limit (CNY equivalent)",
  maxCnyDescription: "Checked against the final checkout total including shipping, tax, and fees. Default: CNY 200.",
  maxCnyUnit: "CNY",
  maxCnyInvalid: "Enter a valid amount between 1 and 100000.",
  allowFxTitle: "Convert foreign currencies",
  allowFxDescription: (bufferPct) =>
    `Converts foreign totals using a 24h public reference FX cache plus a +${bufferPct}% buffer. Fails closed to confirmation if rates are missing or stale.`,
  priceThresholdTitle: "Cap price increase",
  priceThresholdDescription:
    "When enabled, requires confirmation if the checkout price exceeds the expected price by more than this percentage. Off means unlimited.",
  priceThresholdUnlimited: "Unlimited",
  priceThresholdInvalid: "Enter a percentage between 0 and 500.",
  directOnlyTitle: "Direct 1-on-1 user chats only",
  directOnlyDescription:
    "On by default: blocks routines, channels/group chats, external messaging, and teammate turns from auto-paying.",
  blockAutoRenewTitle: "Block subscriptions & auto-renew",
  blockAutoRenewDescription:
    "Always require confirmation for recurring subscriptions or auto-renewing charges regardless of amount.",
  agentsRowTitle: "Agents allowed to auto-approve",
  agentsRowDescription:
    "No agents selected by default (zero implicit grant). Newly created agents are not granted access automatically.",
  agentsDialogTitle: "Small-payment auto-approval",
  agentsDialogListLabel: "Agents allowed to use small-payment auto-approval",
  agentsLoading: "Loading…",
  agentsEmptyServer: "No agents",
  agentsTriggerAria: (selected, total) => `Choose agents allowed to auto-approve (${selected}/${total})`,
};

export function customLanCopy(locale: TranslatedLocale): CustomLanCopy {
  if (locale === "zh") return ZH_COPY;
  if (locale === "zh-Hant") return ZH_HANT_COPY;
  return EN_COPY;
}
