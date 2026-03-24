use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: i64,
    pub role: String,
    pub exp: usize,
    pub iat: usize,
}

pub fn hash_password(password: &str) -> Result<String, argon2::password_hash::Error> {
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt)?;
    Ok(hash.to_string())
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    match PasswordHash::new(hash) {
        Ok(parsed) => Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok(),
        Err(_) => false,
    }
}

pub fn create_access_token(user_id: i64, role: &str, secret: &str, ttl_minutes: i64) -> anyhow::Result<String> {
    let now = Utc::now();
    let exp = now + Duration::minutes(ttl_minutes);

    let claims = Claims {
        sub: user_id,
        role: role.to_string(),
        iat: now.timestamp() as usize,
        exp: exp.timestamp() as usize,
    };

    let token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )?;

    Ok(token)
}

pub fn verify_access_token(token: &str, secret: &str) -> anyhow::Result<Claims> {
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )?;
    Ok(data.claims)
}

pub fn create_refresh_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn hash_refresh_token(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

pub fn refresh_token_expiry(ttl_days: i64) -> chrono::DateTime<Utc> {
    Utc::now() + Duration::days(ttl_days)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_hash_roundtrip_works() {
        let password = "S3curePasswordValue!";
        let hash = hash_password(password).expect("password hash should succeed");

        assert!(verify_password(password, &hash));
        assert!(!verify_password("wrong-password", &hash));
    }

    #[test]
    fn refresh_tokens_are_random_and_hash_deterministic() {
        let token_a = create_refresh_token();
        let token_b = create_refresh_token();

        assert_ne!(token_a, token_b);
        assert_eq!(hash_refresh_token(&token_a), hash_refresh_token(&token_a));
        assert_ne!(hash_refresh_token(&token_a), hash_refresh_token(&token_b));
    }

    #[test]
    fn access_token_creation_and_verification_works() {
        let secret = "this_is_a_long_test_secret_for_unit_tests_only";
        let token = create_access_token(42, "admin", secret, 5)
            .expect("access token creation should succeed");

        let claims = verify_access_token(&token, secret).expect("token verification should succeed");
        assert_eq!(claims.sub, 42);
        assert_eq!(claims.role, "admin");
        assert!(claims.exp > claims.iat);
    }

    #[test]
    fn refresh_expiry_moves_into_future() {
        let expiry = refresh_token_expiry(7);
        assert!(expiry > Utc::now());
    }
}
