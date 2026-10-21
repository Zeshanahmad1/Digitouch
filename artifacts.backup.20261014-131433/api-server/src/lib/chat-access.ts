/**
 * The "New group" form creates groups with an empty member list (there is no member
 * picker), which means "the whole team". Previously such a group was visible to admins
 * only, because members had to be listed explicitly. A group with no explicit members is
 * team-wide; a group with an explicit member list stays restricted to those members.
 */
export const validMemberIds = (value: unknown): number[] =>
  Array.isArray(value) ? value.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];

export const isTeamWideGroup = (kind: unknown, memberIds: unknown): boolean =>
  String(kind ?? "") === "group" && validMemberIds(memberIds).length === 0;
