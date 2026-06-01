import jwt from 'jsonwebtoken';

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET || 'super_secret_key_for_collaborative_document_editor_123!', {
    expiresIn: '30d',
  });
};

export default generateToken;
