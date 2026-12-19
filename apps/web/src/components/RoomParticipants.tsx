import type { RoomSnapshot } from "@qkd/protocol";
import type { Session } from "../lib/session";
import { UsersIcon } from "./Icons";

interface Props {
  room: RoomSnapshot;
  session: Session;
  compact?: boolean;
}

export default function RoomParticipants({ room, session, compact = false }: Props) {
  return (
    <div className={`participants ${compact ? "participants-compact" : ""}`} aria-label="Room participants">
      {(["ALICE", "BOB"] as const).map((role) => {
        const p = room.participants.find((participant) => participant.role === role);
        const isYou = p?.id === session.participantId;
        const name = p ? p.displayName : role === "BOB" ? "Waiting for Bob" : "Open seat";
        return (
          <div className={`participant ${p?.connected ? "online" : ""}`} key={role}>
            <span className={`avatar ${role.toLowerCase()}`} aria-hidden="true">
              {p ? p.displayName.slice(0, 1).toUpperCase() : role === "ALICE" ? "A" : "B"}
            </span>
            <span className="participant-copy">
              <span className="participant-name">
                {name}
                {isYou && <span className="you-tag">you</span>}
              </span>
              <span className="participant-role">
                {role === "ALICE" ? "Alice · creator" : "Bob · invitee"}
                <span className={`presence ${p?.connected ? "on" : "off"}`}>
                  <i aria-hidden="true" />
                  {p?.connected ? "Online" : p ? "Offline" : "Not joined"}
                </span>
              </span>
            </span>
            {!compact && !p && (
              <span className="participant-hint" title="Waiting for participant to join">
                <UsersIcon size={14} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
