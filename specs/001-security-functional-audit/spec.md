# Feature Specification: Security and Functional Audit Remediation

**Feature Branch**: `001-security-functional-audit`

**Created**: 2026-12-16

**Status**: Complete

**Input**: User description: "we need to audit this codebase for functionality and security using speckit."

**Clarified 2026-12-16**: the owner confirmed the trust model and wants managed services to provide the
server features, with no server to deploy or maintain.

This spec states how the quiz must behave. Where it falls short today, and the evidence, is in
[research.md](./research.md).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Quiz content is available and cannot be tampered with (Priority: P1)

A visitor opens the quiz and gets genuine Pokémon names and images. Only the maintainer can change them.

**Why this priority**: Without content nothing works, and tampered content reaches every player.

**Independent Test**: Load a solo round, then attempt to change content as an anonymous visitor.

**Acceptance Scenarios**:

1. **Given** a configured installation, **When** a visitor starts a solo round, **Then** questions load.
2. **Given** an anonymous visitor, **When** they try to add, change or overwrite a Pokémon or image, **Then** it is refused.
3. **Given** the maintainer's private credential, **When** they run the import, **Then** content is updated.

---

### User Story 2 - A multiplayer game is fair and finishes (Priority: P1)

A group plays a full game. Everyone sees the same question, the first correct player is credited, and scores agree.

**Why this priority**: This is the core multiplayer promise.

**Independent Test**: Play a game with a host and two players, including wrong, simultaneous and late answers.

**Acceptance Scenarios**:

1. **Given** two players answer correctly, **When** the second answer arrives, **Then** the first player is still shown as first.
2. **Given** the host answers first, **When** results are shown, **Then** the host is credited on every screen.
3. **Given** every player has answered incorrectly, **When** the last answer arrives, **Then** the game moves on without host action.
4. **Given** a question was skipped, **When** a late answer for it arrives, **Then** the current question is unaffected.
5. **Given** a game in progress, **When** someone joins, **Then** they see the same Pokémon as everyone else from the next question.
6. **Given** the start page, **When** the host chooses party mode, **Then** the party screen opens and can be shown full screen.

---

### User Story 3 - A room survives hostile or broken messages (Priority: P1)

A participant sending malformed or forged messages cannot crash the host, inject foreign images or invent points.

**Why this priority**: The party screen is shared, and one message can currently take it down.

**Independent Test**: Send malformed, forged and out-of-range messages to a running room.

**Acceptance Scenarios**:

1. **Given** a TV lobby, **When** a participant with no name appears, **Then** the screen keeps working.
2. **Given** a running game, **When** a non-host asks to end it, **Then** the host continues.
3. **Given** a running game, **When** a message claims 99,999 points, **Then** scores do not change.
4. **Given** a question with an image from an unknown source, **When** it arrives, **Then** the image is not loaded.

---

### User Story 4 - Players can replay and leave (Priority: P2)

After a game, the host can start another with any settings, and any player can leave.

**Why this priority**: Replay is offered today but breaks; reloading the page is the only workaround.

**Independent Test**: Play two consecutive games with different settings, then leave and join another room.

**Acceptance Scenarios**:

1. **Given** a finished 5-question game, **When** the host selects 20 questions and replays, **Then** 20 questions are played.
2. **Given** a finished Gen 1 game, **When** the host selects Gen 2, **Then** the new game starts.
3. **Given** any replay, **When** it starts, **Then** scores and round history are empty for everyone.
4. **Given** the lobby, game or results screen, **When** a player leaves, **Then** they return to a fresh multiplayer home.
5. **Given** a failed connection or full room, **When** a player tries to join, **Then** they see the reason.

---

### User Story 5 - Solo rounds behave predictably (Priority: P3)

A solo player sees feedback for every answer, and restarting never skips a question.

**Why this priority**: The round still completes today, with visible glitches.

**Independent Test**: Finish a round, and restart within two seconds of answering.

**Acceptance Scenarios**:

1. **Given** the last question, **When** it is answered, **Then** feedback is shown before the summary.
2. **Given** an answered question, **When** the player restarts at once, **Then** the new first question stays.
3. **Given** the answer is Pidgeotto, **When** the player answers Pidgeot, **Then** it is wrong.

### Edge Cases

- Two players choose the same name.
- The host closes the tab, loses network or the TV crashes without notice: the game continues.
- A player disconnects without leaving: questions close at the time limit.
- A player's clock is wrong.
- Nidoran♀ and Nidoran♂ in typed answers and in multiple choice.
- The selected pool has fewer Pokémon than the requested question count.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST load quiz content and show a clear error when it cannot, in every mode.
- **FR-002**: Anonymous visitors MUST have read-only access to content and images.
- **FR-003**: Content import MUST require a private credential that is never sent to visitors.
- **FR-004**: Who was first, the points awarded and when a game ends MUST be decided in one trusted place, not on players' devices.
- **FR-005**: Each answer MUST be tied to a question, and answers to past questions MUST be ignored.
- **FR-006**: A question MUST advance when all active players have answered, or a time limit expires.
- **FR-007**: Late joiners MUST see the same question as existing players.
- **FR-008**: Invalid room messages MUST be discarded without affecting the game.
- **FR-009**: Images MUST only load from the project's own image source.
- **FR-010**: Players in a room MUST be distinguishable even when their names match.
- **FR-011**: Each new game MUST reset scores and history and use the full selected pool.
- **FR-012**: Players MUST be able to leave from every multiplayer screen.
- **FR-013**: Connection failure, a full room and an unknown room code MUST be shown to the player. A running game MUST continue if the host disconnects.
- **FR-014**: The party screen MUST offer the same generations as the regular host lobby.
- **FR-015**: Solo MUST show feedback for the last answer and cancel pending question changes on exit.
- **FR-016**: Another Pokémon's name MUST NOT count as a misspelling, and multiple choice MUST match exactly.
- **FR-017**: Sounds MUST work wherever the app is hosted.
- **FR-018**: Every release MUST pass automated tests and have no known high-severity production vulnerabilities.
- **FR-019**: Running the quiz MUST NOT require the owner to operate a server.
- **FR-020**: During a question, the Pokémon's name MUST NOT be sent to players, except as one of the choices.

### Key Entities

- **Pokémon**: A quiz subject with a number, name and image.
- **Room**: A temporary game space identified by a code, with one host.
- **Player**: A room participant with a distinct identity, display name and score.
- **Question**: One Pokémon in a game, with a position and optional choices.
- **Answer**: A player's response to a specific question.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of anonymous attempts to change content are refused.
- **SC-002**: All clients show identical scores and winners at the end of 100% of test games.
- **SC-003**: No game waits more than 30 seconds on a question without host action.
- **SC-004**: No message in the hostile-message test set crashes a screen or changes a score.
- **SC-005**: Two consecutive games with different settings complete without a reload.
- **SC-006**: Zero of the 251 names are accepted as the answer for a different Pokémon.
- **SC-007**: Every audit finding is fixed or explicitly accepted by the owner.

## Assumptions

- This is a casual party game without accounts, prizes or stored personal data.
- Players holding the room code are semi-trusted (confirmed by the owner). They cannot act as the host
  or as another player, but a determined one could match an image against the public quiz content to
  find its name. Preventing that is out of scope.
- "Nidoran" is accepted for either form in typed answers.
- Typed questions time out after 30 seconds.
- A reachable backend is a dependency. It is shared with another of the owner's games, which must not be affected.
