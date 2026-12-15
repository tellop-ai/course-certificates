//! Course certificates: a school's public record of who finished which course.
//!
//! The school's own wallet (the owner) gives a certificate to a student's
//! wallet, and may cancel one later with a short reason. Anyone can read a
//! certificate by its number, and every certificate of one wallet.
//!
//! A certificate never moves to another wallet: this contract has no call that
//! moves one. Nothing is ever erased either: a cancelled certificate stays
//! readable, marked as cancelled, with the reason the school wrote.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, IntoVal,
    String, Val, Vec,
};
use stellar_access::ownable::{self, OwnableError};
use stellar_macros::only_owner;

#[cfg(test)]
mod test;

/// The most characters each text may have: the school's name, a student's
/// name, a course's name and the reason for a cancel.
const MOST_CHARACTERS: u32 = 64;
/// One character takes at most 4 bytes, so no text kept here is longer than this.
const MOST_BYTES: usize = 4 * MOST_CHARACTERS as usize;
/// The most certificates one wallet may have, so a wallet's list is always
/// short enough to read in one call. A cancelled certificate still counts.
const MOST_PER_WALLET: u32 = 10;

/// Every refusal this contract makes, numbered from 900 so that none reads as
/// the test money's (1 to 15) or OpenZeppelin's (100 and up).
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The school's name given at publish is not text of 1 to 64 characters.
    SchoolNameLength = 900,
    /// The student's name is not text of 1 to 64 characters.
    StudentNameLength = 901,
    /// The course's name is not text of 1 to 64 characters.
    CourseNameLength = 902,
    /// This wallet already has 10 certificates, the most one wallet may have.
    WalletIsFull = 903,
    /// No certificate has this number.
    NoSuchCertificate = 904,
    /// This certificate is already cancelled.
    AlreadyCancelled = 905,
    /// The reason for the cancel is not text of 1 to 64 characters.
    ReasonLength = 906,
}

/// One certificate, as anyone reads it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Certificate {
    /// Its number: the first certificate is 1, the next is 2.
    pub number: u32,
    /// The student's wallet. It never changes.
    pub student: Address,
    /// The student's name, as the school wrote it.
    pub student_name: String,
    /// The course's name.
    pub course: String,
    /// When it was given, in seconds (the network's own clock).
    pub given_at: u64,
    /// Whether the school cancelled it.
    pub cancelled: bool,
    /// When it was cancelled, in seconds, or 0 while it is valid.
    pub cancelled_at: u64,
    /// The school's reason for the cancel, or empty while it is valid.
    pub cancel_reason: String,
}

/// The school, as anyone reads it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct School {
    /// The school's name, fixed when the contract is published.
    pub name: String,
    /// The school's own wallet: the only one that gives and cancels.
    pub owner: Address,
    /// How many certificates were given in all. It is also the last number.
    pub certificates_given: u32,
}

// Each key carries the app's own word, so none is one of OpenZeppelin's
// (`Owner` is theirs: it holds the school's wallet).
#[contracttype]
#[derive(Clone)]
enum DataKey {
    /// The school's name.
    SchoolName,
    /// How many certificates were given in all.
    CertificateCount,
    /// One certificate, by its number.
    Certificate(u32),
    /// The numbers of one wallet's certificates, the oldest first.
    WalletCertificates(Address),
}

#[contract]
pub struct Certificates;

#[contractimpl]
impl Certificates {
    /// Runs once, when the contract is published: checks and stores the school's wallet and the school's name.
    pub fn __constructor(e: &Env, owner: Address, school_name: String) {
        if !is_allowed_text(&school_name) {
            panic_with_error!(e, Error::SchoolNameLength);
        }
        ownable::set_owner(e, &owner);
        e.storage()
            .instance()
            .set(&DataKey::SchoolName, &school_name);
        keep_school_alive(e);
    }

    /// Owner only: gives `student` a certificate for `course`, and answers its number.
    #[only_owner]
    pub fn give(
        e: &Env,
        student: Address,
        student_name: String,
        course: String,
    ) -> Result<u32, Error> {
        if !is_allowed_text(&student_name) {
            return Err(Error::StudentNameLength);
        }
        if !is_allowed_text(&course) {
            return Err(Error::CourseNameLength);
        }
        let list = DataKey::WalletCertificates(student.clone());
        let mut numbers = wallet_numbers(e, &list);
        if numbers.len() >= MOST_PER_WALLET {
            return Err(Error::WalletIsFull);
        }
        let number = certificates_given(e) + 1;
        let certificate = Certificate {
            number,
            student,
            student_name,
            course,
            given_at: e.ledger().timestamp(),
            cancelled: false,
            cancelled_at: 0,
            cancel_reason: String::from_str(e, ""),
        };
        numbers.push_back(number);
        save(e, &DataKey::Certificate(number), &certificate);
        save(e, &list, &numbers);
        e.storage()
            .instance()
            .set(&DataKey::CertificateCount, &number);
        keep_school_alive(e);
        Ok(number)
    }

    /// Owner only: cancels certificate `number` with a short `reason`. It stays readable, marked as cancelled.
    #[only_owner]
    pub fn cancel(e: &Env, number: u32, reason: String) -> Result<(), Error> {
        let key = DataKey::Certificate(number);
        let mut certificate: Certificate = e
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoSuchCertificate)?;
        if certificate.cancelled {
            return Err(Error::AlreadyCancelled);
        }
        if !is_allowed_text(&reason) {
            return Err(Error::ReasonLength);
        }
        certificate.cancelled = true;
        certificate.cancelled_at = e.ledger().timestamp();
        certificate.cancel_reason = reason;
        save(e, &key, &certificate);
        keep_alive(e, &DataKey::WalletCertificates(certificate.student));
        keep_school_alive(e);
        Ok(())
    }

    /// Anyone: the certificate with this number, or nothing when no certificate has it.
    pub fn certificate(e: &Env, number: u32) -> Option<Certificate> {
        e.storage().persistent().get(&DataKey::Certificate(number))
    }

    /// Anyone: every certificate of `student`, the oldest first, at most 10.
    pub fn certificates_of(e: &Env, student: Address) -> Vec<Certificate> {
        let mut certificates = Vec::new(e);
        for number in wallet_numbers(e, &DataKey::WalletCertificates(student)).iter() {
            if let Some(certificate) = Self::certificate(e, number) {
                certificates.push_back(certificate);
            }
        }
        certificates
    }

    /// Anyone: the school's name, the school's wallet and how many certificates were given.
    pub fn school(e: &Env) -> School {
        let owner = ownable::get_owner(e)
            .unwrap_or_else(|| panic_with_error!(e, OwnableError::OwnerNotSet));
        // The constructor always stores the name, so it is there.
        let name: String = e.storage().instance().get(&DataKey::SchoolName).unwrap();
        School {
            name,
            owner,
            certificates_given: certificates_given(e),
        }
    }
}

/// How many certificates were given in all: 0 before the first.
fn certificates_given(e: &Env) -> u32 {
    e.storage()
        .instance()
        .get(&DataKey::CertificateCount)
        .unwrap_or(0)
}

/// The numbers of one wallet's certificates: none before its first.
fn wallet_numbers(e: &Env, list: &DataKey) -> Vec<u32> {
    e.storage()
        .persistent()
        .get(list)
        .unwrap_or_else(|| Vec::new(e))
}

/// Whether `text` is real text of 1 to 64 characters.
fn is_allowed_text(text: &String) -> bool {
    matches!(characters(text), Some(count) if count >= 1 && count <= MOST_CHARACTERS)
}

/// How many characters `text` has, or `None` when it is longer than any text
/// kept here, or is not text that every reader shows as it was written.
fn characters(text: &String) -> Option<u32> {
    let length = text.len() as usize;
    if length > MOST_BYTES {
        return None;
    }
    let mut bytes = [0u8; MOST_BYTES];
    text.copy_into_slice(&mut bytes[..length]);
    // A call can hand in any bytes, so they are read as text (UTF-8) first.
    // Bytes that are not text would show as other marks in an app, or not at
    // all, and the certificate could then not be read there.
    let read = core::str::from_utf8(&bytes[..length]).ok()?;
    // Readers drop the invisible mark U+FEFF from the start of a text, so a
    // text that starts with it would not be read back as it was written.
    if read.starts_with('\u{FEFF}') {
        return None;
    }
    // Characters, not bytes: "ş" is one character, though it takes two bytes.
    Some(read.chars().count() as u32)
}

/// Stores a record and keeps it alive.
fn save<V: IntoVal<Env, Val>>(e: &Env, key: &DataKey, value: &V) {
    e.storage().persistent().set(key, value);
    keep_alive(e, key);
}

/// Keeps one record alive for as long as the network allows from now.
fn keep_alive(e: &Env, key: &DataKey) {
    let longest = e.storage().max_ttl();
    e.storage().persistent().extend_ttl(key, longest, longest);
}

/// Keeps the contract's own record (the school's wallet, its name and the count) alive just as long.
fn keep_school_alive(e: &Env) {
    let longest = e.storage().max_ttl();
    e.storage().instance().extend_ttl(longest, longest);
}
