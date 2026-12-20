// Fixture for docs/src/content/docs/guides/use-actor.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { EventBus, Machine } from "@pplnd/core";
import { useActor } from "@pplnd/react";
import { type ReactNode, useEffect, useState } from "react";

type CartItem = { readonly id: string; readonly name: string; readonly quantity: number; };
type CartState =
	| Machine.State<"empty", void, "items">
	| Machine.State<"items", { readonly items: readonly CartItem[]; }, "empty">;
type CartEvents = {
	readonly ITEM_ADDED: { readonly item: CartItem; };
	readonly ITEM_REMOVED: { readonly id: string; };
	readonly cartCleared: void;
};
declare const cartMachine: Machine<CartState, CartEvents>;

declare function Badge(props: { readonly value: number; }): ReactNode;
declare function EmptyCart(): ReactNode;
declare function ItemRow(props: { readonly item: CartItem; readonly onRemove: () => void; }): ReactNode;

type SessionEvents = {
	readonly cardInserted: { readonly terminalId: string; };
	readonly cardApproved: { readonly authorizationId: string; };
	readonly cardEjected: void;
};
declare const approve: (
	cardInserted: SessionEvents["cardInserted"],
	cardApproved: SessionEvents["cardApproved"],
) => void;
declare function Spinner(): ReactNode;
declare function InsertCard(): ReactNode;

// --- block: cart badge and item list ---
// Cart.state.ts — module-scope actor + named projections
const cartActor = Machine.interpret(cartMachine, { initial: Machine.state("empty") });

const selectCount = (s: CartState) => (Machine.is("items")(s) ? s.value.items.length : 0);
const selectItems = (s: CartState) => (Machine.is("items")(s) ? s.value.items : null);

// HeaderBadge.view.tsx — re-renders only when the count changes
export function HeaderBadge() {
	const { state: count } = useActor(cartActor, selectCount);
	return <Badge value={count} />;
}

// ItemList.view.tsx — re-renders only when the items slice changes
export function ItemList() {
	const { state: items, send } = useActor(cartActor, selectItems);
	if (items === null) { return <EmptyCart />; }
	return items.map((item) => (
		<ItemRow key={item.id} item={item} onRemove={() => send({ kind: "ITEM_REMOVED", value: { id: item.id } })} />
	));
}

// --- block: controlling a checkout sequence ---
export function CheckoutPanel({ sessionBus }: { sessionBus: EventBus<SessionEvents>; }) {
	const [phase, setPhase] = useState<"waiting" | "authorizing">("waiting");

	useEffect(
		() =>
			EventBus.subscribe(sessionBus, ["cardInserted", "cardApproved"], {
				ordered: true,
				strict: true,
				reset: "cardEjected",
			}).collect((payloads) => {
				setPhase("authorizing");
				approve(payloads.cardInserted, payloads.cardApproved);
			}),
		[sessionBus],
	);

	return phase === "authorizing" ? <Spinner /> : <InsertCard />;
}
