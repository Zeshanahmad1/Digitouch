import { z } from "zod";

export const HealthCheckResponse = z.object({
  status: z.string(),
});

export const CreateDatabaseBody = z.object({
  name: z.string().min(1),
  columns: z.array(z.string()).optional(),
});

export const GetDatabaseParams = z.object({
  databaseId: z.coerce.number().int().positive(),
});

export const UpdateDatabaseParams = z.object({
  databaseId: z.coerce.number().int().positive(),
});

export const UpdateDatabaseBody = z
  .object({
    name: z.string().min(1).optional(),
    columns: z.array(z.string()).optional(),
  })
  .passthrough();

export const DeleteDatabaseParams = z.object({
  databaseId: z.coerce.number().int().positive(),
});

export const ListDatabaseRowsParams = z.object({
  databaseId: z.coerce.number().int().positive(),
});

export const CreateDatabaseRowBody = z.object({
  values: z.record(z.string(), z.any()),
});

export const CreateDuplicateAnalysisBody = z.object({
  name: z.string().optional(),
  idColumn: z.string().min(1),
  rows: z.array(z.record(z.string(), z.any())),
});

export const GetDuplicateAnalysisParams = z.object({
  analysisId: z.coerce.number().int().positive(),
});

export const TranslateTextBody = z.object({
  text: z.string().min(1),
  toLanguage: z.string().min(1),
  fromLanguage: z.string().optional(),
  autoDetect: z.boolean().optional(),
});

export const CreateTicketBody = z
  .object({
    sender: z.string().min(1),
    subject: z.string().min(1),
    body: z.string().default(""),
    priority: z.string().optional(),
  })
  .passthrough();

export const UpdateTicketParams = z.object({
  ticketId: z.coerce.number().int().positive(),
});

export const UpdateTicketBody = z
  .object({
    status: z.string().optional(),
    priority: z.string().optional(),
    assignedTo: z.number().nullable().optional(),
    assignedName: z.string().nullable().optional(),
    subject: z.string().optional(),
    body: z.string().optional(),
  })
  .passthrough();

export const ListTicketRepliesParams = z.object({
  ticketId: z.coerce.number().int().positive(),
});

export const SendTicketReplyParams = z.object({
  ticketId: z.coerce.number().int().positive(),
});

export const SendTicketReplyBody = z
  .object({
    body: z.string().default(""),
    html: z.string().optional(),
    subject: z.string().optional(),
    to: z.string().optional(),
    cc: z.string().optional(),
    bcc: z.string().optional(),
    attachments: z.array(z.any()).optional(),
  })
  .passthrough();

export const CreateReplyTemplateBody = z
  .object({
    name: z.string().min(1),
    subject: z.string().optional(),
    body: z.string().min(1),
    category: z.string().optional(),
  })
  .passthrough();

export const CreateConversationBody = z
  .object({
    name: z.string().min(1),
    kind: z.string().default("group"),
    memberIds: z.array(z.coerce.number()).default([]),
    description: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
  })
  .passthrough();

export const ListMessagesParams = z.object({
  conversationId: z.coerce.number().int().positive(),
});

export const CreateMessageBody = z
  .object({
    body: z.string().default(""),
    quotedMessageId: z.number().nullable().optional(),
    attachmentName: z.string().nullable().optional(),
    attachmentUrl: z.string().nullable().optional(),
  })
  .passthrough();

export const DeleteMessageParams = z.object({
  messageId: z.coerce.number().int().positive(),
});

export const CreateNoticeBody = z
  .object({
    title: z.string().min(1),
    body: z.string().default(""),
    priority: z.string().optional(),
  })
  .passthrough();

export const UpdateNoticeParams = z.object({
  noticeId: z.coerce.number().int().positive(),
});

export const UpdateNoticeBody = z
  .object({
    title: z.string().optional(),
    body: z.string().optional(),
    priority: z.string().optional(),
  })
  .passthrough();

export const DeleteNoticeParams = z.object({
  noticeId: z.coerce.number().int().positive(),
});

export const UpdateMemberRoleParams = z.object({
  memberId: z.coerce.number().int().positive(),
});

export const CreateMeetingBody = z
  .object({
    title: z.string().min(1),
    scheduledAt: z.string().min(1),
    provider: z.string().optional(),
  })
  .passthrough();
