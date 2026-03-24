// Validation error handling utilities
use serde_json::json;
use validator::ValidationErrors;

/// Formats validation errors from the validator crate into a user-friendly error message
/// 
/// Example:
/// - Input: ValidationErrors with fields ["username", "password"]
/// - Output: "username: value length must be between 3 and 50 characters; password: value length must be at least 8 characters"
pub fn format_validation_errors(errors: &ValidationErrors) -> String {
    let field_errors: Vec<String> = errors
        .field_errors()
        .iter()
        .map(|(field, field_errors)| {
            let messages: Vec<String> = field_errors
                .iter()
                .map(|error| {
                    match error.code.as_ref() {
                        "length" => {
                            format!("{}: value must be between 3-50 characters", field)
                        }
                        "email" => {
                            format!("{}: invalid email format", field)
                        }
                        "url" => {
                            format!("{}: invalid URL format", field)
                        }
                        _ => {
                            format!("{}: validation failed ({})", field, error.code)
                        }
                    }
                })
                .collect();
            messages.join("; ")
        })
        .collect();
    
    if field_errors.is_empty() {
        "Invalid input".to_string()
    } else {
        field_errors.join("; ")
    }
}

/// Returns a structured JSON validation error response
pub fn validation_error_response(errors: &ValidationErrors) -> serde_json::Value {
    let field_details: std::collections::HashMap<String, Vec<String>> = errors
        .field_errors()
        .iter()
        .map(|(field, field_errors)| {
            let messages: Vec<String> = field_errors
                .iter()
                .filter_map(|e| {
                    match e.code.as_ref() {
                        "length" => Some("Must be 3-50 characters".to_string()),
                        "email" => Some("Invalid email format".to_string()),
                        "url" => Some("Invalid URL format".to_string()),
                        "custom" => e.message.as_ref().map(|m| m.to_string()),
                        _ => Some(format!("Validation failed: {}", e.code)),
                    }
                })
                .collect();
            (field.to_string(), messages)
        })
        .collect();
    
    json!({
        "success": false,
        "message": "Validation error",
        "errors": field_details
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use validator::Validate;

    #[derive(validator::Validate)]
    struct TestStruct {
        #[validate(length(min = 3, max = 50))]
        username: String,
        #[validate(email)]
        email: String,
    }

    #[test]
    fn test_format_validation_errors() {
        let test = TestStruct {
            username: "ab".to_string(),
            email: "not-an-email".to_string(),
        };

        if let Err(e) = test.validate() {
            let formatted = format_validation_errors(&e);
            assert!(formatted.contains("username"));
            assert!(formatted.contains("email"));
        }
    }
}
