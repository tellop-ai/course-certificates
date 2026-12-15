//! One test for each promise of the certificates contract: the publish, the
//! school's give and cancel, what anyone reads, and every refusal, each limit
//! exactly on it and one on each side. No test reaches the network or reads a
//! file.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, EnvTestConfig, Ledger as _, MockAuth, MockAuthInvoke,
    },
    vec, Env, IntoVal, InvokeError, Symbol,
};

/// Ledger counts written out here, not taken from the contract, so a change to
/// how long it keeps its records fails a test. They are the network's own
/// kind of numbers: a day of ledgers, the shortest life of a new record and the
/// longest life any record may have.
const ONE_DAY: u32 = 17_280;
const SHORTEST_LIFE: u32 = 120 * ONE_DAY;
const LONGEST_LIFE: u32 = 180 * ONE_DAY;

const SCHOOL_NAME: &str = "Lakeside Academy";

/// How a call ended: with its answer, with one of the contract's own refusals,
/// or stopped before the contract's own rules because the owner did not sign.
#[derive(Debug, PartialEq)]
enum Ended<T> {
    Answered(T),
    Refused(Error),
    OwnerDidNotSign,
}

fn ended<T, C>(result: Result<Result<T, C>, Result<Error, InvokeError>>) -> Ended<T> {
    match result {
        Ok(Ok(answer)) => Ended::Answered(answer),
        Err(Ok(refusal)) => Ended::Refused(refusal),
        // The network stops a call that its owner did not sign, with no number
        // of the contract's own. A test that expects this ending then makes
        // the same call with the owner's signature, to show that the missing
        // signature was the only thing in its way.
        Err(Err(InvokeError::Abort)) => Ended::OwnerDidNotSign,
        _ => panic!("the call ended in a way that no test here expects"),
    }
}

/// A test environment that writes no snapshot files.
fn new_env() -> Env {
    Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    })
}

fn text(e: &Env, value: &str) -> String {
    String::from_str(e, value)
}

/// Publishes the contract with its two values, as Tellop's publish does: no signature is mocked.
fn publish(e: &Env, owner: &Address, school_name: &str) -> Address {
    e.register(
        Certificates,
        CertificatesArgs::__constructor(owner, &text(e, school_name)),
    )
}

/// One published school. A call is signed only by the wallet the test names.
struct Desk {
    e: Env,
    owner: Address,
    id: Address,
    school: CertificatesClient<'static>,
}

impl Desk {
    fn new() -> Self {
        let e = new_env();
        e.ledger().set_min_persistent_entry_ttl(SHORTEST_LIFE);
        e.ledger().set_max_entry_ttl(LONGEST_LIFE);
        let owner = Address::generate(&e);
        // Registered with nothing mocked: a constructor that asked for a signature fails here, as at publish.
        let id = publish(&e, &owner, SCHOOL_NAME);
        let school = CertificatesClient::new(&e, &id);
        Desk {
            e,
            owner,
            id,
            school,
        }
    }

    fn wallet(&self) -> Address {
        Address::generate(&self.e)
    }

    /// A give that only `signer` signed.
    fn give_as(
        &self,
        signer: &Address,
        student: &Address,
        student_name: &str,
        course: &str,
    ) -> Ended<u32> {
        let student_name = text(&self.e, student_name);
        let course = text(&self.e, course);
        ended(
            self.school
                .mock_auths(&[MockAuth {
                    address: signer,
                    invoke: &MockAuthInvoke {
                        contract: &self.id,
                        fn_name: "give",
                        args: (student, &student_name, &course).into_val(&self.e),
                        sub_invokes: &[],
                    },
                }])
                .try_give(student, &student_name, &course),
        )
    }

    /// The owner's give.
    fn give(&self, student: &Address, student_name: &str, course: &str) -> Ended<u32> {
        self.give_as(&self.owner, student, student_name, course)
    }

    /// A cancel that only `signer` signed.
    fn cancel_as(&self, signer: &Address, number: u32, reason: &str) -> Ended<()> {
        let reason = text(&self.e, reason);
        ended(
            self.school
                .mock_auths(&[MockAuth {
                    address: signer,
                    invoke: &MockAuthInvoke {
                        contract: &self.id,
                        fn_name: "cancel",
                        args: (number, &reason).into_val(&self.e),
                        sub_invokes: &[],
                    },
                }])
                .try_cancel(&number, &reason),
        )
    }

    /// The owner's cancel.
    fn cancel(&self, number: u32, reason: &str) -> Ended<()> {
        self.cancel_as(&self.owner, number, reason)
    }

    /// The numbers of a wallet's certificates, in the order the contract answers them.
    fn numbers_of(&self, student: &Address) -> std::vec::Vec<u32> {
        self.school
            .certificates_of(student)
            .iter()
            .map(|certificate| certificate.number)
            .collect()
    }

    /// How many ledgers one record still has to live.
    fn life_of(&self, key: &DataKey) -> u32 {
        self.e
            .as_contract(&self.id, || self.e.storage().persistent().get_ttl(key))
    }

    /// How many ledgers the contract's own record still has to live.
    fn life_of_school(&self) -> u32 {
        self.e
            .as_contract(&self.id, || self.e.storage().instance().get_ttl())
    }

    fn pass_ledgers(&self, ledgers: u32) {
        let now = self.e.ledger().sequence();
        self.e.ledger().set_sequence_number(now + ledgers);
    }
}

/* ------------------------------------------------------------------------ */
/* Publishing                                                               */
/* ------------------------------------------------------------------------ */

#[test]
fn t01_publish_asks_no_signature_and_stores_the_school() {
    let e = new_env();
    let owner = Address::generate(&e);
    // Nothing is mocked: a constructor that asked for any signature would fail this register.
    let id = publish(&e, &owner, SCHOOL_NAME);
    // Checked before any other call, so it is the publish's own list.
    assert!(e.auths().is_empty());
    let school = CertificatesClient::new(&e, &id).school();
    assert_eq!(
        school,
        School {
            name: text(&e, SCHOOL_NAME),
            owner,
            certificates_given: 0,
        }
    );
}

#[test]
fn t02_a_school_name_of_1_and_of_64_characters_is_taken() {
    let e = new_env();
    let owner = Address::generate(&e);
    for name in ["A", &"n".repeat(64), &"Ş".repeat(64)] {
        let id = publish(&e, &owner, name);
        assert_eq!(
            CertificatesClient::new(&e, &id).school().name,
            text(&e, name)
        );
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #900)")]
fn t03_an_empty_school_name_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), "");
}

#[test]
#[should_panic(expected = "Error(Contract, #900)")]
fn t04_a_school_name_of_65_characters_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), &"n".repeat(65));
}

/* ------------------------------------------------------------------------ */
/* Giving                                                                   */
/* ------------------------------------------------------------------------ */

#[test]
fn t05_the_owner_gives_certificates_and_each_gets_the_next_number() {
    let desk = Desk::new();
    let ada = desk.wallet();
    let bora = desk.wallet();

    desk.e.ledger().set_timestamp(1_800_000_000);
    assert_eq!(
        desk.give(&ada, "Ada Yılmaz", "Web Design 101"),
        Ended::Answered(1)
    );
    desk.e.ledger().set_timestamp(1_800_000_600);
    assert_eq!(
        desk.give(&bora, "Bora Çelik", "Web Design 101"),
        Ended::Answered(2)
    );
    desk.e.ledger().set_timestamp(1_800_086_400);
    assert_eq!(
        desk.give(&ada, "Ada Yılmaz", "Data Basics"),
        Ended::Answered(3)
    );

    let first = Certificate {
        number: 1,
        student: ada.clone(),
        student_name: text(&desk.e, "Ada Yılmaz"),
        course: text(&desk.e, "Web Design 101"),
        given_at: 1_800_000_000,
        cancelled: false,
        cancelled_at: 0,
        cancel_reason: text(&desk.e, ""),
    };
    let third = Certificate {
        number: 3,
        course: text(&desk.e, "Data Basics"),
        given_at: 1_800_086_400,
        ..first.clone()
    };
    assert_eq!(desk.school.certificate(&1), Some(first.clone()));
    assert_eq!(desk.school.certificate(&2).unwrap().student, bora);
    assert_eq!(desk.school.certificate(&2).unwrap().given_at, 1_800_000_600);
    // A wallet's certificates come the oldest first, and only its own.
    assert_eq!(
        desk.school.certificates_of(&ada),
        vec![&desk.e, first, third]
    );
    assert_eq!(desk.numbers_of(&bora), [2]);
    assert_eq!(desk.school.school().certificates_given, 3);
}

#[test]
fn t06_only_the_owner_gives() {
    let desk = Desk::new();
    let ada = desk.wallet();
    let stranger = desk.wallet();

    // Nobody signed.
    assert!(desk
        .school
        .try_give(&ada, &text(&desk.e, "Ada"), &text(&desk.e, "Course"))
        .is_err());
    // Another wallet signed, then the student signed for herself.
    assert_eq!(
        desk.give_as(&stranger, &ada, "Ada", "Course"),
        Ended::OwnerDidNotSign
    );
    assert_eq!(
        desk.give_as(&ada, &ada, "Ada", "Course"),
        Ended::OwnerDidNotSign
    );

    assert_eq!(desk.school.certificate(&1), None);
    assert!(desk.numbers_of(&ada).is_empty());
    assert_eq!(desk.school.school().certificates_given, 0);
    // The very same give goes through once the owner signs it.
    assert_eq!(desk.give(&ada, "Ada", "Course"), Ended::Answered(1));
}

#[test]
fn t07_a_student_name_has_1_to_64_characters() {
    let desk = Desk::new();
    let refused = Ended::Refused(Error::StudentNameLength);
    let mut given = 0;
    // Exactly on each limit: 1 and 64 characters, whatever bytes each character takes.
    for name in [
        "A",
        &"n".repeat(63),
        &"n".repeat(64),
        &"ş".repeat(64),
        &"あ".repeat(64),
        &"🎓".repeat(64),
    ] {
        given += 1;
        assert_eq!(
            desk.give(&desk.wallet(), name, "Course"),
            Ended::Answered(given)
        );
        assert_eq!(
            desk.school.certificate(&given).unwrap().student_name,
            text(&desk.e, name)
        );
    }
    // One past each limit: no character, and 65 of them.
    for name in [
        "",
        &"n".repeat(65),
        &"ş".repeat(65),
        &"あ".repeat(65),
        &"🎓".repeat(65),
        // Longer than any text the contract keeps: 257 bytes.
        &"n".repeat(257),
        &"n".repeat(5_000),
    ] {
        assert_eq!(desk.give(&desk.wallet(), name, "Course"), refused);
    }
    assert_eq!(desk.school.school().certificates_given, given);
}

#[test]
fn t08_a_course_name_has_1_to_64_characters() {
    let desk = Desk::new();
    let refused = Ended::Refused(Error::CourseNameLength);
    let mut given = 0;
    for course in ["C", &"c".repeat(63), &"c".repeat(64), &"Ğ".repeat(64)] {
        given += 1;
        assert_eq!(
            desk.give(&desk.wallet(), "Ada", course),
            Ended::Answered(given)
        );
        assert_eq!(
            desk.school.certificate(&given).unwrap().course,
            text(&desk.e, course)
        );
    }
    for course in ["", &"c".repeat(65), &"Ğ".repeat(65), &"c".repeat(257)] {
        assert_eq!(desk.give(&desk.wallet(), "Ada", course), refused);
    }
    // With both names wrong, the student's name is the one named.
    assert_eq!(
        desk.give(&desk.wallet(), "", ""),
        Ended::Refused(Error::StudentNameLength)
    );
    assert_eq!(desk.school.school().certificates_given, given);
}

#[test]
fn t09_a_wallet_has_at_most_10_certificates() {
    let desk = Desk::new();
    let ada = desk.wallet();
    let bora = desk.wallet();

    for number in 1..=9 {
        assert_eq!(desk.give(&ada, "Ada", "Course"), Ended::Answered(number));
    }
    assert_eq!(desk.numbers_of(&ada).len(), 9);
    // Exactly on the limit: the tenth is given.
    assert_eq!(desk.give(&ada, "Ada", "Course"), Ended::Answered(10));
    assert_eq!(desk.numbers_of(&ada), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // One past it: the eleventh is refused, and nothing changes.
    assert_eq!(
        desk.give(&ada, "Ada", "Course"),
        Ended::Refused(Error::WalletIsFull)
    );
    assert_eq!(desk.numbers_of(&ada).len(), 10);
    assert_eq!(desk.school.school().certificates_given, 10);
    // A cancelled certificate still counts, because it is still on the record.
    assert_eq!(desk.cancel(4, "Given by mistake"), Ended::Answered(()));
    assert_eq!(
        desk.give(&ada, "Ada", "Course"),
        Ended::Refused(Error::WalletIsFull)
    );
    // The limit is each wallet's own: another wallet still gets one, with the next number.
    assert_eq!(desk.give(&bora, "Bora", "Course"), Ended::Answered(11));
}

/* ------------------------------------------------------------------------ */
/* Cancelling                                                               */
/* ------------------------------------------------------------------------ */

#[test]
fn t10_the_owner_cancels_a_certificate_and_it_stays_readable() {
    let desk = Desk::new();
    let ada = desk.wallet();
    desk.e.ledger().set_timestamp(1_800_000_000);
    desk.give(&ada, "Ada Yılmaz", "Web Design 101");
    desk.give(&ada, "Ada Yılmaz", "Data Basics");

    desk.e.ledger().set_timestamp(1_800_500_000);
    assert_eq!(
        desk.cancel(1, "Given to the wrong student"),
        Ended::Answered(())
    );

    let cancelled = desk.school.certificate(&1).unwrap();
    assert_eq!(
        cancelled,
        Certificate {
            number: 1,
            student: ada.clone(),
            student_name: text(&desk.e, "Ada Yılmaz"),
            course: text(&desk.e, "Web Design 101"),
            given_at: 1_800_000_000,
            cancelled: true,
            cancelled_at: 1_800_500_000,
            cancel_reason: text(&desk.e, "Given to the wrong student"),
        }
    );
    // It is still on the wallet's list, and the other certificate is untouched.
    let list = desk.school.certificates_of(&ada);
    assert_eq!(list.len(), 2);
    assert_eq!(list.get(0), Some(cancelled));
    let other = list.get(1).unwrap();
    assert_eq!(
        (other.number, other.cancelled, other.cancelled_at),
        (2, false, 0)
    );
    assert_eq!(other.cancel_reason, text(&desk.e, ""));
    // A cancel gives no number back and takes none away.
    assert_eq!(desk.school.school().certificates_given, 2);
}

#[test]
fn t11_only_the_owner_cancels() {
    let desk = Desk::new();
    let ada = desk.wallet();
    let stranger = desk.wallet();
    desk.give(&ada, "Ada", "Course");

    // Nobody signed.
    assert!(desk
        .school
        .try_cancel(&1, &text(&desk.e, "No reason"))
        .is_err());
    // Another wallet signed, then the student signed for her own certificate.
    assert_eq!(
        desk.cancel_as(&stranger, 1, "No reason"),
        Ended::OwnerDidNotSign
    );
    assert_eq!(desk.cancel_as(&ada, 1, "No reason"), Ended::OwnerDidNotSign);

    assert!(!desk.school.certificate(&1).unwrap().cancelled);
    // The very same cancel goes through once the owner signs it.
    assert_eq!(desk.cancel(1, "No reason"), Ended::Answered(()));
}

#[test]
fn t12_a_cancel_needs_a_certificate_that_exists_and_is_still_valid() {
    let desk = Desk::new();
    let ada = desk.wallet();
    desk.give(&ada, "Ada", "Course");
    desk.give(&ada, "Ada", "Course");
    let missing = Ended::Refused(Error::NoSuchCertificate);

    // One below the first number and one past the last.
    assert_eq!(desk.cancel(0, "Reason"), missing);
    assert_eq!(desk.cancel(3, "Reason"), missing);
    // Exactly the first and the last number.
    desk.e.ledger().set_timestamp(500);
    assert_eq!(desk.cancel(1, "Reason"), Ended::Answered(()));
    assert_eq!(desk.cancel(2, "Reason"), Ended::Answered(()));
    // A second cancel is refused, and keeps the first reason and time.
    desk.e.ledger().set_timestamp(900);
    assert_eq!(
        desk.cancel(1, "Another reason"),
        Ended::Refused(Error::AlreadyCancelled)
    );
    let first = desk.school.certificate(&1).unwrap();
    assert_eq!(first.cancel_reason, text(&desk.e, "Reason"));
    assert_eq!(first.cancelled_at, 500);
    // The certificate is looked at before the reason.
    assert_eq!(desk.cancel(3, ""), missing);
    assert_eq!(desk.cancel(1, ""), Ended::Refused(Error::AlreadyCancelled));
}

#[test]
fn t13_a_reason_has_1_to_64_characters() {
    let desk = Desk::new();
    let refused = Ended::Refused(Error::ReasonLength);
    let mut number = 0;
    for reason in [
        "R",
        &"r".repeat(63),
        &"r".repeat(64),
        &"ö".repeat(64),
        &"🎓".repeat(64),
    ] {
        number += 1;
        desk.give(&desk.wallet(), "Ada", "Course");
        assert_eq!(desk.cancel(number, reason), Ended::Answered(()));
        assert_eq!(
            desk.school.certificate(&number).unwrap().cancel_reason,
            text(&desk.e, reason)
        );
    }
    number += 1;
    desk.give(&desk.wallet(), "Ada", "Course");
    for reason in ["", &"r".repeat(65), &"ö".repeat(65), &"r".repeat(257)] {
        assert_eq!(desk.cancel(number, reason), refused);
    }
    assert!(!desk.school.certificate(&number).unwrap().cancelled);
}

/* ------------------------------------------------------------------------ */
/* Only text is written                                                     */
/* ------------------------------------------------------------------------ */

#[test]
fn t17_bytes_that_are_not_text_are_refused_wherever_a_text_is_written() {
    let desk = Desk::new();
    let ada = desk.wallet();
    // The signature is not what this test is about.
    desk.e.mock_all_auths();
    let name = text(&desk.e, "Ada");
    let course = text(&desk.e, "Course");
    assert_eq!(
        ended(desk.school.try_give(&ada, &name, &course)),
        Ended::Answered(1)
    );

    // A call from outside the page can carry any bytes. None of these is text
    // that an app can show as it was written: one letter and then 255 bytes
    // that belong to no character, 64 bytes that never appear in text, half of
    // the letter "ş" alone and after a letter, half of a pair that only means
    // something as a pair, and the invisible mark that readers drop from the
    // start of a text, alone and before a name.
    let mut one_letter_then_loose_bytes = [0x80u8; 256];
    one_letter_then_loose_bytes[0] = b'A';
    let not_text = [
        String::from_bytes(&desk.e, &one_letter_then_loose_bytes),
        String::from_bytes(&desk.e, &[0xFFu8; 64]),
        String::from_bytes(&desk.e, &[0xC5]),
        String::from_bytes(&desk.e, &[b'A', 0xC5]),
        String::from_bytes(&desk.e, &[0xED, 0xA0, 0x80]),
        text(&desk.e, "\u{FEFF}"),
        text(&desk.e, "\u{FEFF}Ada"),
    ];
    for bytes in not_text.iter() {
        assert_eq!(
            ended(desk.school.try_give(&ada, bytes, &course)),
            Ended::Refused(Error::StudentNameLength)
        );
        assert_eq!(
            ended(desk.school.try_give(&ada, &name, bytes)),
            Ended::Refused(Error::CourseNameLength)
        );
        assert_eq!(
            ended(desk.school.try_cancel(&1, bytes)),
            Ended::Refused(Error::ReasonLength)
        );
    }
    // Nothing was written: there is one certificate, and it is still valid.
    assert_eq!(desk.school.school().certificates_given, 1);
    assert_eq!(desk.numbers_of(&ada), [1]);
    assert!(!desk.school.certificate(&1).unwrap().cancelled);

    // The mark is refused only at the start. Inside a text it is a character like any other.
    let mark_inside = text(&desk.e, "A\u{FEFF}da");
    assert_eq!(
        ended(desk.school.try_give(&ada, &mark_inside, &course)),
        Ended::Answered(2)
    );
    assert_eq!(
        desk.school.certificate(&2).unwrap().student_name,
        mark_inside
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #900)")]
fn t18_a_school_name_that_is_not_text_is_refused() {
    let e = new_env();
    let owner = Address::generate(&e);
    e.register(
        Certificates,
        CertificatesArgs::__constructor(&owner, &String::from_bytes(&e, &[0xFFu8; 64])),
    );
}

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

#[test]
fn t14_anyone_reads_with_no_signature_and_an_unknown_number_or_wallet_answers_nothing() {
    let desk = Desk::new();
    let ada = desk.wallet();
    // Before the first give.
    assert_eq!(desk.school.certificate(&0), None);
    assert_eq!(desk.school.certificate(&1), None);
    assert!(desk.numbers_of(&ada).is_empty());

    desk.give(&ada, "Ada", "Course");
    // No signature is mocked for any of these reads.
    assert_eq!(desk.school.certificate(&0), None);
    assert_eq!(desk.school.certificate(&1).unwrap().student, ada);
    assert_eq!(desk.school.certificate(&2), None);
    assert_eq!(desk.school.certificate(&u32::MAX), None);
    assert_eq!(desk.numbers_of(&ada), [1]);
    assert!(desk.numbers_of(&desk.wallet()).is_empty());
    assert_eq!(desk.school.school().owner, desk.owner);
    assert!(desk.e.auths().is_empty());
}

#[test]
fn t15_a_certificate_never_moves_to_another_wallet() {
    let desk = Desk::new();
    let ada = desk.wallet();
    let bora = desk.wallet();
    desk.give(&ada, "Ada", "Course");
    desk.give(&bora, "Bora", "Course");
    desk.cancel(2, "Reason");

    // The contract has no call by any name a token moves under, whoever signs.
    desk.e.mock_all_auths();
    for name in ["transfer", "transfer_from", "approve", "move_to", "burn"] {
        let moved = desk.e.try_invoke_contract::<Val, soroban_sdk::Error>(
            &desk.id,
            &Symbol::new(&desk.e, name),
            (ada.clone(), bora.clone(), 1u32).into_val(&desk.e),
        );
        assert!(moved.is_err(), "{name}");
    }
    // After every call the contract does have, each certificate is where it was given.
    assert_eq!(desk.school.certificate(&1).unwrap().student, ada);
    assert_eq!(desk.school.certificate(&2).unwrap().student, bora);
    assert_eq!(desk.numbers_of(&ada), [1]);
    assert_eq!(desk.numbers_of(&bora), [2]);
}

#[test]
fn t19_the_schools_wallet_never_changes_and_the_publish_never_runs_again() {
    let desk = Desk::new();
    let stranger = desk.wallet();
    let another_name = text(&desk.e, "Another School");
    desk.give(&desk.wallet(), "Ada", "Course");

    // The contract has no call that hands the school to another wallet, gives
    // the school up, replaces the contract's program or runs the publish
    // again, whoever signs and whatever is handed in.
    desk.e.mock_all_auths();
    for name in [
        "transfer_ownership",
        "accept_ownership",
        "renounce_ownership",
        "set_owner",
        "upgrade",
        "__constructor",
    ] {
        let inputs: [Vec<Val>; 4] = [
            Vec::new(&desk.e),
            (stranger.clone(),).into_val(&desk.e),
            (stranger.clone(), 1_000u32).into_val(&desk.e),
            (stranger.clone(), another_name.clone()).into_val(&desk.e),
        ];
        for input in inputs {
            let changed = desk.e.try_invoke_contract::<Val, soroban_sdk::Error>(
                &desk.id,
                &Symbol::new(&desk.e, name),
                input,
            );
            assert!(changed.is_err(), "{name}");
        }
    }
    assert_eq!(
        desk.school.school(),
        School {
            name: text(&desk.e, SCHOOL_NAME),
            owner: desk.owner.clone(),
            certificates_given: 1,
        }
    );
    // The school's wallet still gives, and the stranger still does not.
    assert_eq!(
        desk.give_as(&stranger, &stranger, "Ada", "Course"),
        Ended::OwnerDidNotSign
    );
    assert_eq!(desk.give(&stranger, "Ada", "Course"), Ended::Answered(2));
}

/* ------------------------------------------------------------------------ */
/* Staying alive                                                            */
/* ------------------------------------------------------------------------ */

#[test]
fn t16_each_give_and_cancel_keeps_what_it_writes_alive_for_the_longest_the_network_allows() {
    let desk = Desk::new();
    let ada = desk.wallet();
    let bora = desk.wallet();
    let first = DataKey::Certificate(1);
    let adas_list = DataKey::WalletCertificates(ada.clone());

    // From the publish on, the school's own record has the longest life.
    assert_eq!(desk.life_of_school(), LONGEST_LIFE);

    desk.pass_ledgers(ONE_DAY);
    assert_eq!(desk.life_of_school(), LONGEST_LIFE - ONE_DAY);
    desk.give(&ada, "Ada", "Course");
    assert_eq!(desk.life_of(&first), LONGEST_LIFE);
    assert_eq!(desk.life_of(&adas_list), LONGEST_LIFE);
    assert_eq!(desk.life_of_school(), LONGEST_LIFE);

    // A give to another wallet renews the school's record, and leaves Ada's records as they were.
    desk.pass_ledgers(30 * ONE_DAY);
    desk.give(&bora, "Bora", "Course");
    assert_eq!(desk.life_of(&DataKey::Certificate(2)), LONGEST_LIFE);
    assert_eq!(desk.life_of(&first), LONGEST_LIFE - 30 * ONE_DAY);
    assert_eq!(desk.life_of(&adas_list), LONGEST_LIFE - 30 * ONE_DAY);
    assert_eq!(desk.life_of_school(), LONGEST_LIFE);

    // A cancel renews the certificate, its wallet's list and the school's record.
    desk.pass_ledgers(60 * ONE_DAY);
    desk.cancel(1, "Reason");
    assert_eq!(desk.life_of(&first), LONGEST_LIFE);
    assert_eq!(desk.life_of(&adas_list), LONGEST_LIFE);
    assert_eq!(desk.life_of_school(), LONGEST_LIFE);

    // A read renews nothing.
    desk.pass_ledgers(ONE_DAY);
    desk.school.certificate(&1);
    desk.school.certificates_of(&ada);
    desk.school.school();
    assert_eq!(desk.life_of(&first), LONGEST_LIFE - ONE_DAY);
    assert_eq!(desk.life_of(&adas_list), LONGEST_LIFE - ONE_DAY);
    assert_eq!(desk.life_of_school(), LONGEST_LIFE - ONE_DAY);
}
