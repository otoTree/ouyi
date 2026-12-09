import type {
  Dictionaries,
  Track,
  Category,
  Status,
  roles,
  contractStates,
  fees,
} from "./catalog";
export type MemberView = {
  id: string;
  email: string;
  name: string;
  role: keyof typeof roles;
  status: "active" | "invited" | "disabled";
  version: number;
  isRoot: boolean;
  mustChangePassword: boolean;
  emailNotifications: boolean;
  hasWebhook: boolean;
  projectIds: string[];
};
export type Project = {
  id: string;
  companyId: string;
  name: string;
  description: string;
  policySubcategoryId: string | null;
  category: Category;
  status: Status;
  ownerMemberId: string | null;
  ownerName: string;
  ownerAvailable: boolean;
  latestProgress: string;
  nextAction: string;
  nextFollowUp: string | null;
  progressUpdatedAt: string | null;
  updatedAt: string;
  version: number;
};
export type Contract = {
  id: string;
  companyId: string;
  projectId: string | null;
  name: string;
  status: keyof typeof contractStates;
  feeType: keyof typeof fees;
  amount: string;
  received: string;
  invoiced: string;
  cost: string;
  terms: string;
  paymentDue: string | null;
  version: number;
};
export type ProgressLog = {
  id: string;
  projectId: string;
  authorName: string;
  content: string;
  statusId: string | null;
  statusName: string | null;
  recordKind: "progress" | "contract" | "finance";
  contractChange: ProgressContractChange | null;
  attachments: Pick<Attachment, "id" | "fileName" | "mimeType" | "size">[];
  nextAction: string;
  nextFollowUp: string | null;
  createdAt: string;
};
export type ContractSnapshot = Pick<
  Contract,
  | "id"
  | "name"
  | "status"
  | "feeType"
  | "amount"
  | "received"
  | "invoiced"
  | "cost"
  | "paymentDue"
  | "terms"
>;
export type ProgressContractChange = {
  before: ContractSnapshot | null;
  after: ContractSnapshot;
};
export type Participant = { id: string; name: string; memberId: string | null };
export type Company = {
  id: string;
  name: string;
  entityType: "company" | "team";
  track: Track;
  serviceLevel: number;
  industry: string;
  contact: string;
  phone: string;
  focus: string;
  notes: string;
  version: number;
  updatedAt: string;
  participants: Participant[];
  projects: Project[];
  contracts: Contract[];
  logs: ProgressLog[];
};
export type WorkspaceData = {
  dictionaries: Dictionaries;
  me: MemberView;
  companies: Company[];
  scope: string;
};
export type Attachment = {
  id: string;
  companyId: string;
  projectId: string | null;
  contractId: string | null;
  progressLogId: string | null;
  kind: "material" | "contract";
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploaderName: string;
  createdAt: string;
  projectName: string;
};
export type Reminder = {
  id: string;
  createdAt: string;
  readAt: string | null;
  projects: (Project & { companyName: string })[];
};
export type NotificationConfig = {
  enabled: boolean;
  intervalDays: number;
  nextRunAt: string;
  emailEnabled: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpFrom: string;
  hasSmtpPassword: boolean;
  webhookEnabled: boolean;
  version: number;
};

export const fileResultKinds = {
  contract_record: "合同记录",
  contract: "合同附件",
  material: "项目材料",
  template: "公共模板",
} as const;
export type FileResultKind = keyof typeof fileResultKinds;
export type FileSearchResult = {
  id: string;
  kind: FileResultKind;
  name: string;
  mimeType: string | null;
  size: number | null;
  companyId: string | null;
  companyName: string | null;
  projectId: string | null;
  projectName: string | null;
  contractId: string | null;
  contractName: string | null;
  uploaderName: string | null;
  createdAt: string;
  updatedAt: string;
  version: number | null;
};
export type FileSearchPage = {
  items: FileSearchResult[];
  total: number;
  page: number;
  pageSize: number;
};
