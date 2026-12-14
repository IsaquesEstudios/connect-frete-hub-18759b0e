export function shouldHideUnloadedConversation(input: {
  query: string;
  filterActive: boolean;
  hasMoreConversations: boolean;
  hasLastMessage: boolean;
}): boolean {
  return (
    !input.query.trim() &&
    !input.filterActive &&
    input.hasMoreConversations &&
    !input.hasLastMessage
  );
}
