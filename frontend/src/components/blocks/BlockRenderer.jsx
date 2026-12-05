import React from "react";
import TextBlock from "./TextBlock";
import Heading1Block from "./Heading1Block";
import Heading2Block from "./Heading2Block";
import Heading3Block from "./Heading3Block";
import ChecklistBlock from "./ChecklistBlock";
import ToggleBlock from "./ToggleBlock";
import BulletBlock from "./BulletBlock";
import NumberedBlock from "./NumberedBlock";
import ImageBlock from "./ImageBlock";
import CodeBlock from "./CodeBlock";
import DividerBlock from "./DividerBlock";
import EmbedBlock from "./EmbedBlock";
import SubPageBlock from "./SubPageBlock";
import ColumnsBlock from "./ColumnsBlock";
import InlineDatabaseBlock from "./InlineDatabaseBlock";
import TableBlock from "./TableBlock";
import FocusTimerBlock from "./FocusTimerBlock";
import {
  QuoteBlock,
  CalloutBlock,
  EquationBlock,
  MediaBlock,
  BookmarkBlock,
  ContentsBlock,
  BreadcrumbBlock,
  SyncedBlock,
} from "./AdvancedBlocks";
import { useDocument } from "./DocumentContext";

const MAP = {
  text: TextBlock,
  heading1: Heading1Block,
  heading2: Heading2Block,
  heading3: Heading3Block,
  checklist: ChecklistBlock,
  toggle: ToggleBlock,
  bullet: BulletBlock,
  numbered: NumberedBlock,
  image: ImageBlock,
  code: CodeBlock,
  divider: DividerBlock,
  embed: EmbedBlock,
  subpage: SubPageBlock,
  columns: ColumnsBlock,
  inline_database: InlineDatabaseBlock,
  table: TableBlock,
  focus_timer: FocusTimerBlock,
  quote: QuoteBlock,
  callout: CalloutBlock,
  equation: EquationBlock,
  toc: ContentsBlock,
  file: MediaBlock,
  audio: MediaBlock,
  video: MediaBlock,
  bookmark: BookmarkBlock,
  breadcrumb: BreadcrumbBlock,
  synced: SyncedBlock,
};
export default function BlockRenderer({
  block,
  canEdit = false,
  depth = 0,
  ...props
}) {
  const context = useDocument();
  const Component = MAP[block.type];
  if (depth > 12)
    return (
      <p className="text-sm text-red-600">Maximum nesting depth reached.</p>
    );
  if (!Component)
    return (
      <p className="text-sm text-gray-500">Unsupported block: {block.type}</p>
    );
  return (
    <Component
      {...props}
      block={block}
      canEdit={canEdit && !context.publicContext && !props.publicContext}
      depth={depth}
      publicContext={props.publicContext ?? context.publicContext}
      pageId={props.pageId ?? context.pageId}
      onUpdate={props.onUpdate || (() => {})}
      onDelete={props.onDelete || (() => {})}
    />
  );
}
